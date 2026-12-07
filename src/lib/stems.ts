/** Renderer-side types for the MDX-Net stem separator in the desktop build. */

export interface StemModel {
  file: string;
  name: string;
}

export interface StemProbe {
  ok: boolean;
  models: StemModel[];
  dirs: string[];
  error: string;
  ffmpeg: boolean;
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
  start: (options: { audio: string; name: string; modelFile: string }) => Promise<{ ok: boolean; jobId?: string; error?: string }>;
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
