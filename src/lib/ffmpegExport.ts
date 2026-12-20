import { drawFrame } from './renderer';
import { preloadSongInfo } from './songInfo';
import type { AudioEngine } from './audioEngine';
import type { BackgroundMedia, Project } from '../types';

/**
 * Offline rendering through ffmpeg in the Electron main process: the canvas is
 * drawn frame by frame and piped as PNGs into libx264, which is far faster than
 * recording the screen in real time and works while the window is in the
 * background. Only available in the desktop build (see electron/preload.cjs).
 */

interface RenderStartOptions {
  width: number;
  height: number;
  fps: number;
  suggestedName: string;
  /** mp4, mov, mkv or webm. */
  format?: string;
  audio?: string;
  audioExt?: string;
}

interface RenderBridge {
  probe(): Promise<{ available: boolean; reason?: string }>;
  start(
    options: RenderStartOptions,
  ): Promise<{ ok: boolean; jobId?: string; canceled?: boolean; error?: string }>;
  frame(jobId: string, pixels: Uint8Array): Promise<{ ok: boolean; error?: string }>;
  finish(jobId: string): Promise<{ ok: boolean; path?: string; canceled?: boolean; error?: string }>;
  cancel(jobId: string): Promise<{ ok: boolean }>;
}

declare global {
  interface Window {
    karaokeRender?: RenderBridge;
  }
}

export interface FfmpegRenderOptions {
  /** data: URL of the imported audio, or '' for a silent render. */
  audioDataUrl: string;
  suggestedName: string;
  /** Output frame size in pixels. */
  width: number;
  height: number;
  fps: number;
  /** Output file extension: mp4, mov, mkv or webm. */
  format: string;
  onProgress?: (ratio: number) => void;
  signal?: { cancelled: boolean };
}

const AUDIO_EXT: Record<string, string> = {
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/wave': 'wav',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/x-flac': 'flac',
  'audio/webm': 'webm',
};

function audioPayload(dataUrl: string): { base64: string; ext: string } | null {
  const match = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,(.*)$/s.exec(dataUrl || '');
  if (!match) return null;
  const mime = (match[1] || 'audio/mpeg').toLowerCase();
  return { base64: match[2], ext: AUDIO_EXT[mime] || 'bin' };
}

/** The desktop bridge exists only when the app runs inside Electron. */
export async function ffmpegRenderAvailable(): Promise<boolean> {
  try {
    const result = await window.karaokeRender?.probe();
    return !!result?.available;
  } catch {
    return false;
  }
}

/**
 * Length of the background video. MediaRecorder WebM files report Infinity
 * until they are fully scanned, so fall back to what the element can seek to.
 */
function videoDuration(video: HTMLVideoElement): number {
  if (Number.isFinite(video.duration) && video.duration > 0) return video.duration;
  const ranges = video.seekable;
  if (ranges && ranges.length > 0) return ranges.end(ranges.length - 1);
  return 0;
}

/**
 * Seek a background video to an exact frame. The element is paused, so this is
 * a plain decode of one frame; the timeout keeps a broken video from hanging the
 * whole render.
 */
function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = videoDuration(video);
  if (duration <= 0) return Promise.resolve();
  const target = ((time % duration) + duration) % duration;
  if (Math.abs(video.currentTime - target) < 0.01 && video.readyState >= 2) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      video.removeEventListener('seeked', finish);
      window.clearTimeout(timer);
      resolve();
    };
    const timer = window.setTimeout(finish, 800);
    video.addEventListener('seeked', finish);
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
}

/**
 * Chromium silently drops seeks on a video element that is not in the document:
 * currentTime stays where it was and every drawn frame is the same picture, so
 * the rendered file shows a frozen background. Keep the render's element in the
 * page but off screen. Playing works either way, which is why only the offline
 * render (it seeks) was affected.
 */
function mountOffscreen(video: HTMLVideoElement): void {
  video.style.cssText =
    'position:fixed;left:-4px;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(video);
}

/**
 * A private video element for one render, opened from the background's source
 * URL. Using a copy keeps the preview element (which the editor owns) untouched.
 */
async function openRenderVideo(bg: BackgroundMedia): Promise<HTMLVideoElement | null> {
  if (bg.kind !== 'video' || !bg.url) return null;
  const video = document.createElement('video');
  video.src = bg.url;
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  mountOffscreen(video);
  const opened = await new Promise<boolean>((resolve) => {
    if (video.readyState >= 2 && video.videoWidth > 0) {
      resolve(true);
      return;
    }
    const timer = window.setTimeout(() => resolve(false), 8000);
    video.addEventListener(
      'loadeddata',
      () => {
        window.clearTimeout(timer);
        resolve(true);
      },
      { once: true },
    );
    video.addEventListener(
      'error',
      () => {
        window.clearTimeout(timer);
        resolve(false);
      },
      { once: true },
    );
  });
  if (!opened) {
    closeRenderVideo(video);
    return null;
  }
  video.pause();
  return video;
}

function closeRenderVideo(video: HTMLVideoElement): void {
  try {
    video.pause();
    video.removeAttribute('src');
    video.load();
  } catch {
    /* already torn down */
  }
  video.remove();
}

export async function renderVideoFfmpeg(
  project: Project,
  bg: BackgroundMedia,
  engine: AudioEngine,
  options: FfmpegRenderOptions,
): Promise<{ path: string } | { canceled: true }> {
  const bridge = window.karaokeRender;
  if (!bridge) throw new Error('ffmpeg rendering is only available in the desktop app.');
  if (!engine.hasAudio) throw new Error('Import an audio file first.');
  if (!project.lines.length) throw new Error('Add lyrics before rendering a video.');

  const duration = Math.max(0.2, engine.duration);
  const fps = Math.max(1, Math.round(options.fps || 30));
  const width = Math.max(16, Math.round(options.width));
  const height = Math.max(16, Math.round(options.height));
  const scale = width / project.style.width;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot create rendering surface.');

  const audio = audioPayload(options.audioDataUrl);
  const start = await bridge.start({
    width,
    height,
    fps,
    format: options.format,
    suggestedName: options.suggestedName,
    audio: audio?.base64,
    audioExt: audio?.ext,
  });
  if (!start.ok || !start.jobId) {
    if (start.canceled) return { canceled: true };
    throw new Error(start.error || 'Could not start ffmpeg.');
  }
  const jobId = start.jobId;

  // The background video is seeked once per frame, so it has to be a mounted
  // copy; seeking the detached preview element returns the same picture forever.
  const renderVideo = await openRenderVideo(bg);
  const frameBg: BackgroundMedia = renderVideo ? { ...bg, video: renderVideo } : bg;

  await preloadSongInfo(project.songInfo);

  try {
    const total = Math.max(1, Math.round(duration * fps));
    for (let i = 0; i < total; i++) {
      if (options.signal?.cancelled) {
        await bridge.cancel(jobId).catch(() => undefined);
        return { canceled: true };
      }
      const time = Math.min(duration, i / fps);
      if (renderVideo) await seekVideo(renderVideo, time);
      drawFrame(ctx, project, frameBg, time, { solid: true, scale });
      // Raw pixels keep the browser out of the encoding path and are not affected
      // by the throttling Chromium applies to canvas encoders in background tabs.
      const image = ctx.getImageData(0, 0, width, height);
      const res = await bridge.frame(jobId, new Uint8Array(image.data.buffer));
      if (!res.ok) throw new Error(res.error || 'ffmpeg rejected a frame.');
      options.onProgress?.((i + 1) / total);
    }
    const done = await bridge.finish(jobId);
    if (done.canceled) return { canceled: true };
    if (!done.ok || !done.path) throw new Error(done.error || 'ffmpeg failed.');
    return { path: done.path };
  } catch (e) {
    await bridge.cancel(jobId).catch(() => undefined);
    throw e;
  } finally {
    if (renderVideo) closeRenderVideo(renderVideo);
  }
}
