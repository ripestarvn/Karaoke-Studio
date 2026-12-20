/** Renderer-side types for the MDX-Net stem separator in the desktop build. */

export interface StemModel {
  file: string;
  name: string;
}

export interface Uvr6Model {
  method: 'vr' | 'mdx' | 'demucs';
  name: string;
}

export interface Uvr6Probe {
  /** Path of UVR_CLI.exe, or '' when UVR 6 is not found. */
  cli: string;
  models: Uvr6Model[];
  error: string;
}

export interface StemProbe {
  ok: boolean;
  models: StemModel[];
  dirs: string[];
  error: string;
  ffmpeg: boolean;
  uvr6?: Uvr6Probe;
}

export interface StemProgress {
  jobId: string;
  percent: number;
  stage: string;
}

export interface StemFile {
  stem: 'instrumental' | 'vocals';
  name: string;
  path: string;
  mime: string;
  /** MP3 bytes, ready to load into the editor. */
  data: string;
}

export interface StemDone {
  jobId: string;
  ok: boolean;
  canceled?: boolean;
  error?: string;
  model?: string;
  files?: StemFile[];
}

interface StemsBridge {
  probe: () => Promise<StemProbe>;
  choose: () => Promise<{ ok: boolean; canceled?: boolean; error?: string; models?: StemModel[]; file?: string }>;
  chooseCli: () => Promise<{ ok: boolean; canceled?: boolean; error?: string; cli?: string; uvr6?: Uvr6Probe }>;
  start: (options: {
    audio: string;
    name: string;
    modelFile?: string;
    uvr?: { method: string; model: string };
  }) => Promise<{ ok: boolean; jobId?: string; error?: string }>;
  cancel: (jobId: string) => Promise<{ ok: boolean }>;
  reveal: (file: string) => Promise<{ ok: boolean; error?: string }>;
  onProgress: (callback: (progress: StemProgress) => void) => () => void;
  onDone: (callback: (done: StemDone) => void) => () => void;
}

declare global {
  interface Window {
    karaokeStems?: StemsBridge;
  }
}

export function stemsBridge(): StemsBridge | null {
  return typeof window !== 'undefined' ? window.karaokeStems ?? null : null;
}

export const stemsAvailable = (): boolean => !!stemsBridge();
