import { drawFrame } from './renderer';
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
 * Seek a background video to an exact frame. The element is paused, so this is
 * a plain decode of one frame; the timeout keeps a broken video from hanging the
 * whole render.
 */
function seekVideo(video: HTMLVideoElement, time: number): Promise<void> {
  const duration = video.duration;
  if (!Number.isFinite(duration) || duration <= 0) return Promise.resolve();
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
    const timer = window.setTimeout(finish, 500);
    video.addEventListener('seeked', finish);
    try {
      video.currentTime = target;
    } catch {
      finish();
    }
  });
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
  const fps = 30;
  const { width, height } = project.style;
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
    suggestedName: options.suggestedName,
    audio: audio?.base64,
    audioExt: audio?.ext,
  });
  if (!start.ok || !start.jobId) {
    if (start.canceled) return { canceled: true };
    throw new Error(start.error || 'Could not start ffmpeg.');
  }
  const jobId = start.jobId;

  try {
    const total = Math.max(1, Math.round(duration * fps));
    const video = bg.kind === 'video' ? bg.video : null;
    video?.pause();
    for (let i = 0; i < total; i++) {
      if (options.signal?.cancelled) {
        await bridge.cancel(jobId).catch(() => undefined);
        return { canceled: true };
      }
      const time = Math.min(duration, i / fps);
      if (video) await seekVideo(video, time);
      drawFrame(ctx, project, bg, time, { solid: true });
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
  }
}
