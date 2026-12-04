import { drawFrame } from './renderer';
import type { AudioEngine } from './audioEngine';
import type { BackgroundMedia, Project } from '../types';

const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/mp4',
];

function pickMime(): string {
  const MR = typeof MediaRecorder !== 'undefined' ? MediaRecorder : null;
  if (MR && typeof MR.isTypeSupported === 'function') {
    for (const m of MIME_CANDIDATES) {
      if (MR.isTypeSupported(m)) return m;
    }
  }
  return 'video/webm';
}

export interface VideoExportOptions {
  fps?: number;
  onProgress?: (ratio: number) => void;
  signal?: { cancelled: boolean };
}

/**
 * Renders the karaoke composition to a video file in real time.
 * The audio graph is captured through a MediaStreamAudioDestinationNode,
 * so the exported file keeps sample-accurate audio.
 */
export async function recordVideo(
  engine: AudioEngine,
  project: Project,
  bg: BackgroundMedia,
  opts: VideoExportOptions = {},
): Promise<{ blob: Blob; extension: string }> {
  if (!engine.hasAudio) throw new Error('Import an audio file first.');
  if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video.');

  const { width, height } = project.style;
  const fps = opts.fps ?? 30;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Cannot create rendering surface.');

  engine.seek(0);
  drawFrame(ctx, project, bg, 0, { solid: true });

  const stream = canvas.captureStream(fps);
  const audioTracks = engine.captureStream().getAudioTracks();
  audioTracks.forEach((track) => stream.addTrack(track));

  const mime = pickMime();
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: Math.max(4_000_000, Math.round(width * height * fps * 0.12)),
    audioBitsPerSecond: 192_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };
  const finished = new Promise<Blob>((resolve) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
  });

  const video = bg.kind === 'video' ? bg.video : null;
  if (video) {
    video.muted = true;
    video.loop = true;
    video.currentTime = 0;
    await video.play().catch(() => undefined);
  }

  recorder.start(200);
  engine.play();

  await new Promise<void>((resolve) => {
    const loop = () => {
      const t = engine.currentTime;
      drawFrame(ctx, project, bg, t, { solid: true });
      if (video && Number.isFinite(video.duration) && video.duration > 0) {
        let drift = video.currentTime - (t % video.duration);
        if (drift > video.duration / 2) drift -= video.duration;
        if (drift < -video.duration / 2) drift += video.duration;
        if (Math.abs(drift) > 0.3) {
          video.currentTime = t % video.duration;
          video.playbackRate = 1;
        } else {
          video.playbackRate = Math.min(1.1, Math.max(0.9, 1 - drift * 0.7));
        }
      }
      opts.onProgress?.(Math.min(1, t / Math.max(0.001, engine.duration)));
      if (opts.signal?.cancelled || t >= engine.duration - 0.03) {
        resolve();
        return;
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  });

  engine.pause();
  if (video) video.pause();
  // Give the encoder a moment to flush the last frames.
  await new Promise((r) => setTimeout(r, 350));
  if (recorder.state !== 'inactive') recorder.stop();
  audioTracks.forEach((t) => stream.removeTrack(t));
  const blob = await finished;
  return { blob, extension: mime.includes('mp4') ? 'mp4' : 'webm' };
}

export function canvasToPng(project: Project, bg: BackgroundMedia, time: number): Promise<Blob> {
  const { width, height } = project.style;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.reject(new Error('Cannot create rendering surface.'));
  drawFrame(ctx, project, bg, time, { solid: false });
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('PNG export failed'))), 'image/png');
  });
}
