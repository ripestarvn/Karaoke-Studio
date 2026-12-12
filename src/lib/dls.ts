/**
 * Read the General MIDI DLS collection that ships with Windows
 * (`C:\Windows\System32\drivers\gm.dls`) and turn it into the samples a small
 * software synthesizer can play.
 *
 * Nothing is bundled with the app: the soundfont (and the samples inside it) stay
 * on the user's machine, so the build carries no third-party sample licence.
 */
import { parseSf2 } from './sf2';

export interface DlsWave {
  data: Int16Array;
  sampleRate: number;
  /** MIDI note the sample was recorded at. */
  unityNote: number;
  /** Fine tuning of the sample in cents. */
  fineTune: number;
  loopStart: number;
  loopLength: number;
  looped: boolean;
}

export interface DlsRegion {
  keyLow: number;
  keyHigh: number;
  velLow: number;
  velHigh: number;
  wave: DlsWave;
}

export interface DlsInstrument {
  bank: number;
  program: number;
  regions: DlsRegion[];
}

export interface DlsSoundfont {
  instruments: Map<string, DlsInstrument>;
}

/** Bridge exposed by electron/preload.cjs; absent in a plain browser. */
export interface SoundfontBridge {
  /** Bytes of the selected soundfont (custom .sf2/.dls, else Windows gm.dls). */
  load(): Promise<{ ok: boolean; name?: string; path?: string; custom?: boolean; data?: Uint8Array; error?: string }>;
  /** Ask the user for another .sf2 / .dls bank and remember it. */
  choose(): Promise<{ ok: boolean; canceled?: boolean; name?: string; path?: string; data?: Uint8Array; error?: string }>;
  /** Forget the chosen bank and go back to Windows gm.dls. */
  reset(): Promise<{ ok: boolean; name?: string; path?: string; data?: Uint8Array; error?: string }>;
  /** Name of the active bank, read without loading the samples. */
  info(): Promise<{ ok: boolean; name?: string; path?: string; custom?: boolean }>;
}

declare global {
  interface Window {
    karaokeSoundfont?: SoundfontBridge;
  }
}

interface Chunk {
  id: string;
  type: string | null;
  body: number;
  end: number;
}

function fourcc(view: DataView, at: number): string {
  return (
    String.fromCharCode(view.getUint8(at)) +
    String.fromCharCode(view.getUint8(at + 1)) +
    String.fromCharCode(view.getUint8(at + 2)) +
    String.fromCharCode(view.getUint8(at + 3))
  );
}

function readChunks(view: DataView, start: number, end: number): Chunk[] {
  const chunks: Chunk[] = [];
  let p = start;
  while (p + 8 <= end) {
    const id = fourcc(view, p);
    const size = view.getUint32(p + 4, true);
    let body = p + 8;
    let type: string | null = null;
    if (id === 'RIFF' || id === 'LIST') {
      type = fourcc(view, p + 8);
      body = p + 12;
    }
    const stop = Math.min(end, body + (type ? size - 4 : size));
    if (stop <= body - 1 && type) break;
    chunks.push({ id, type, body, end: Math.max(body, stop) });
    p = p + 8 + size + (size & 1);
    if (p <= start) break;
  }
  return chunks;
}

/** `wsmp`: unity note, fine tune and the first loop (if any). */
function readWsmp(view: DataView, at: number, sampleCount: number) {
  const unityNote = view.getUint16(at + 4, true) & 0x7f;
  const fineTune = view.getInt16(at + 6, true);
  const loops = view.getUint32(at + 16, true);
  if (!loops) return { unityNote, fineTune, loopStart: 0, loopLength: 0 };
  const loopStart = view.getUint32(at + 28, true);
  const loopLength = view.getUint32(at + 32, true);
  if (loopLength < 8 || loopStart + loopLength > sampleCount) {
    return { unityNote, fineTune, loopStart: 0, loopLength: 0 };
  }
  return { unityNote, fineTune, loopStart, loopLength };
}

function readWave(view: DataView, chunk: Chunk): DlsWave {
  const parts = readChunks(view, chunk.body, chunk.end);
  const fmt = parts.find((p) => p.id === 'fmt ');
  const data = parts.find((p) => p.id === 'data');
  const wsmp = parts.find((p) => p.id === 'wsmp');
  const sampleRate = fmt ? view.getUint32(fmt.body + 4, true) : 22050;
  const count = data ? Math.floor((data.end - data.body) / 2) : 0;
  const samples = new Int16Array(Math.max(0, count));
  if (data) {
    // The `data` chunk is not guaranteed to sit on an even offset, so copy it
    // instead of wrapping the file buffer in a typed array.
    for (let i = 0; i < count; i++) samples[i] = view.getInt16(data.body + i * 2, true);
  }
  const tuning = wsmp
    ? readWsmp(view, wsmp.body, count)
    : { unityNote: 60, fineTune: 0, loopStart: 0, loopLength: 0 };
  return {
    data: samples,
    sampleRate: sampleRate || 22050,
    unityNote: tuning.unityNote,
    fineTune: tuning.fineTune,
    loopStart: tuning.loopStart,
    loopLength: tuning.loopLength,
    looped: tuning.loopLength > 0,
  };
}

/** Parse a DLS Level 1/2 collection (`gm.dls`) into instruments and samples. */
export function parseDls(bytes: Uint8Array): DlsSoundfont {
  if (bytes.byteLength < 12) throw new Error('The soundfont file is empty.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = readChunks(view, 0, bytes.byteLength)[0];
  if (!riff || riff.id !== 'RIFF' || riff.type !== 'DLS ') throw new Error('That file is not a DLS soundfont.');

  const top = readChunks(view, riff.body, riff.end);
  const waveList = top.find((c) => c.id === 'LIST' && c.type === 'wvpl');
  const insList = top.find((c) => c.id === 'LIST' && c.type === 'lins');
  if (!waveList || !insList) throw new Error('That soundfont has no instruments.');

  const waves = readChunks(view, waveList.body, waveList.end).map((c) => readWave(view, c));
  const instruments = new Map<string, DlsInstrument>();

  for (const ins of readChunks(view, insList.body, insList.end)) {
    const parts = readChunks(view, ins.body, ins.end);
    const insh = parts.find((p) => p.id === 'insh');
    const lrgn = parts.find((p) => p.type === 'lrgn');
    if (!insh || !lrgn) continue;
    const bank = view.getUint32(insh.body + 4, true);
    const program = view.getUint32(insh.body + 8, true);

    const regions: DlsRegion[] = [];
    for (const region of readChunks(view, lrgn.body, lrgn.end)) {
      const rp = readChunks(view, region.body, region.end);
      const header = rp.find((p) => p.id === 'rgnh' || p.id === 'rgn2');
      const link = rp.find((p) => p.id === 'wlnk');
      if (!header || !link) continue;
      const table = view.getUint32(link.body + 8, true);
      // gm.dls numbers its waves from zero; a 1-based file is used as a fallback.
      const wave = waves[table] ?? waves[table - 1];
      if (!wave || wave.data.length < 2) continue;
      regions.push({
        keyLow: view.getUint16(header.body, true),
        keyHigh: view.getUint16(header.body + 2, true),
        velLow: view.getUint16(header.body + 4, true),
        velHigh: view.getUint16(header.body + 6, true),
        wave,
      });
    }
    if (regions.length) instruments.set(`${bank}|${program}`, { bank, program, regions });
  }

  if (!instruments.size) throw new Error('That soundfont has no playable instruments.');
  return { instruments };
}

let cached: Promise<DlsSoundfont> | null = null;

function parseSoundfontBytes(bytes: Uint8Array): DlsSoundfont {
  if (bytes.length >= 12) {
    const header = String.fromCharCode(...bytes.subarray(0, 12));
    if (header.startsWith('RIFF') && header.includes('sfbk')) return parseSf2(bytes);
  }
  return parseDls(bytes);
}

/**
 * Load the soundfont chosen on this computer once per session: a custom
 * .sf2 / .dls the user picked, or the General MIDI bank Windows ships.
 * Desktop only: a browser has no way to open a soundfont file.
 */
export function loadWindowsSoundfont(): Promise<DlsSoundfont> {
  if (!cached) {
    cached = (async () => {
      const bridge = typeof window !== 'undefined' ? window.karaokeSoundfont : undefined;
      if (!bridge) throw new Error('The Windows MIDI soundfont is only available in the desktop app.');
      const result = await bridge.load();
      if (!result?.ok || !result.data) {
        throw new Error(result?.error || 'The MIDI soundfont could not be read.');
      }
      return parseSoundfontBytes(new Uint8Array(result.data));
    })();
    cached.catch(() => {
      cached = null;
    });
  }
  return cached;
}

/** Drop the parsed bank so the next render reads the newly chosen file. */
export function resetSoundfontCache(): void {
  cached = null;
}

/** Ask the user for another soundfont; resolves with its name when it loads. */
export async function chooseSoundfont(): Promise<{ name: string; custom: boolean }> {
  const bridge = typeof window !== 'undefined' ? window.karaokeSoundfont : undefined;
  if (!bridge) throw new Error('Another soundfont can only be loaded in the desktop app.');
  const result = await bridge.choose();
  if (result?.canceled) return { name: '', custom: false };
  if (!result?.ok || !result.data) throw new Error(result?.error || 'That soundfont could not be read.');
  // Validate before remembering it in the UI; drop a bank the parser rejects so
  // later renders keep using the previous soundfont.
  try {
    parseSoundfontBytes(new Uint8Array(result.data));
  } catch (error) {
    await bridge.reset().catch(() => undefined);
    throw error;
  }
  resetSoundfontCache();
  return { name: result.name || 'soundfont', custom: true };
}

/** Go back to the bank Windows ships with. */
export async function resetSoundfont(): Promise<string> {
  const bridge = typeof window !== 'undefined' ? window.karaokeSoundfont : undefined;
  if (!bridge) throw new Error('The soundfont can only be changed in the desktop app.');
  const result = await bridge.reset();
  if (!result?.ok) throw new Error(result?.error || 'The Windows soundfont could not be restored.');
  resetSoundfontCache();
  return result.name || 'gm.dls';
}

/** Name of the active soundfont (no samples read). */
export async function soundfontInfo(): Promise<{ name: string; custom: boolean }> {
  const bridge = typeof window !== 'undefined' ? window.karaokeSoundfont : undefined;
  if (!bridge) return { name: '', custom: false };
  try {
    const result = await bridge.info();
    return { name: result?.name || '', custom: !!result?.custom };
  } catch {
    return { name: '', custom: false };
  }
}

/** True when the desktop shell can supply a MIDI soundfont. */
export function soundfontBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.karaokeSoundfont;
}
