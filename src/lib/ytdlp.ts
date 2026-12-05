/** Renderer-side types for the YouTube browser bridge in the desktop build. */

export interface YtEntry {
  id: string;
  title: string;
  channel: string;
  duration: number;
  views: number;
  thumbnail: string;
}

export interface YtProbe {
  available: boolean;
  binary: string;
  ffmpeg: string;
  downloads: string;
}

export interface YtProgress {
  jobId: string;
  /** 0–100, or -1 while the file is being converted. */
  percent: number;
  status: string;
}

export interface YtDone {
  jobId: string;
  ok: boolean;
  path?: string;
  name?: string;
  error?: string;
}

export interface YtDownloadOptions {
  url: string;
  mode: 'audio' | 'video';
  format: string;
  height?: number;
}

interface YtdlpBridge {
  probe: () => Promise<YtProbe>;
  /** Loopback origin whose page can embed the YouTube player (null in a browser). */
  embedOrigin: () => Promise<{ ok: boolean; origin?: string; error?: string }>;
  choose: () => Promise<{ ok: boolean; binary?: string; canceled?: boolean }>;
  search: (options: { query: string; count?: number }) => Promise<{ ok: boolean; items?: YtEntry[]; error?: string }>;
  download: (options: YtDownloadOptions) => Promise<{ ok: boolean; jobId?: string; error?: string }>;
  cancel: (jobId: string) => Promise<{ ok: boolean }>;
  readFile: (file: string) => Promise<{ ok: boolean; name?: string; mime?: string; data?: string; error?: string }>;
  reveal: (file: string) => Promise<{ ok: boolean; error?: string }>;
  onProgress: (callback: (progress: YtProgress) => void) => () => void;
  onDone: (callback: (done: YtDone) => void) => () => void;
}

declare global {
  interface Window {
    karaokeYtdlp?: YtdlpBridge;
  }
}

export function ytdlpBridge(): YtdlpBridge | null {
  return typeof window !== 'undefined' ? window.karaokeYtdlp ?? null : null;
}

export const ytdlpAvailable = (): boolean => !!ytdlpBridge();

/** 3725 -> "1:02:05", 185 -> "3:05" */
export function formatDuration(sec: number): string {
  if (!sec || !Number.isFinite(sec)) return '--:--';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`;
}

/** 1520000 -> "1.5M views" */
export function formatViews(views: number): string {
  if (!views) return '';
  const units: [number, string][] = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'K'],
  ];
  for (const [div, suffix] of units) {
    if (views >= div) return `${(views / div).toFixed(1).replace(/\.0$/, '')}${suffix} views`;
  }
  return `${views} views`;
}

/** Turn a base64 payload from the main process into a File the editor can load. */
export function base64ToFile(base64: string, name: string, mime: string): File {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new File([bytes], name, { type: mime });
}
