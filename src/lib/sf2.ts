/**
 * Read a SoundFont 2 bank (.sf2) into the same instrument/region shape the DLS
 * reader produces, so the MIDI renderer can play any General MIDI soundfont the
 * user has on this computer.
 *
 * Only the parts the renderer needs are read: preset → instrument → zone →
 * sample, with key ranges, root key, tuning and loop points. Envelopes and
 * filters are ignored; the renderer applies its own short attack and release.
 */
import type { DlsInstrument, DlsRegion, DlsSoundfont, DlsWave } from './dls';

/** SoundFont stores the drum kit in bank 128; DLS marks it with the top bit. */
const DRUM_BANK = 0x80000000;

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
    const stop = Math.min(end, body + (type ? Math.max(0, size - 4) : size));
    chunks.push({ id, type, body, end: Math.max(body, stop) });
    const next = p + 8 + size + (size & 1);
    if (next <= p) break;
    p = next;
  }
  return chunks;
}

function cString(view: DataView, at: number, length = 20): string {
  let text = '';
  for (let i = 0; i < length; i++) {
    const code = view.getUint8(at + i);
    if (!code) break;
    text += String.fromCharCode(code);
  }
  return text.trim();
}

interface SampleHeader {
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  sampleRate: number;
  rootKey: number;
  pitchCorrection: number;
}

interface Generator {
  oper: number;
  amount: number;
}

/** Read one bag range (`genNdx` to the next bag's `genNdx`) as generators. */
function zoneGenerators(view: DataView, pgen: Chunk, bagAt: number, nextBagAt: number): Generator[] {
  const startGen = view.getUint16(bagAt, true);
  const endGen = Math.max(startGen, view.getUint16(nextBagAt, true));
  const max = Math.floor((pgen.end - pgen.body) / 4);
  const gens: Generator[] = [];
  for (let i = startGen; i < endGen && i < max; i++) {
    gens.push({
      oper: view.getUint16(pgen.body + i * 4, true),
      amount: view.getUint16(pgen.body + i * 4 + 2, true),
    });
  }
  return gens;
}

function genValue(gens: Generator[], oper: number): number | undefined {
  const found = gens.find((g) => g.oper === oper);
  return found ? found.amount : undefined;
}

/** 16-bit generator values are signed for tuning and key numbers. */
function signed16(value: number): number {
  return value > 0x7fff ? value - 0x10000 : value;
}

function keyRange(gens: Generator[], oper: number, fallback: [number, number]): [number, number] {
  const value = genValue(gens, oper);
  if (value == null) return fallback;
  return [(value >> 8) & 0x7f, value & 0x7f];
}

/** Parse a SoundFont 2 bank. Throws when the file is not a playable SF2. */
export function parseSf2(bytes: Uint8Array): DlsSoundfont {
  if (bytes.byteLength < 12) throw new Error('The soundfont file is empty.');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riff = readChunks(view, 0, bytes.byteLength)[0];
  if (!riff || riff.id !== 'RIFF' || riff.type !== 'sfbk') throw new Error('That file is not a SoundFont 2 bank.');

  const lists = readChunks(view, riff.body, riff.end);
  const sdta = lists.find((c) => c.id === 'LIST' && c.type === 'sdta');
  const pdta = lists.find((c) => c.id === 'LIST' && c.type === 'pdta');
  if (!sdta || !pdta) throw new Error('That soundfont has no sample data.');

  const sdtaChunks = readChunks(view, sdta.body, sdta.end);
  const smpl = sdtaChunks.find((c) => c.id === 'smpl');
  if (!smpl) throw new Error('That soundfont has no samples.');

  const chunks = readChunks(view, pdta.body, pdta.end);
  const need = ['phdr', 'pbag', 'pgen', 'inst', 'ibag', 'igen', 'shdr'];
  const found = new Map<string, Chunk>();
  for (const chunk of chunks) if (need.includes(chunk.id)) found.set(chunk.id, chunk);
  for (const id of need) if (!found.has(id)) throw new Error('That soundfont is missing its instrument tables.');
  const phdr = found.get('phdr')!;
  const pbag = found.get('pbag')!;
  const pgen = found.get('pgen')!;
  const inst = found.get('inst')!;
  const ibag = found.get('ibag')!;
  const igen = found.get('igen')!;
  const shdr = found.get('shdr')!;

  // Samples are 16-bit little endian. View them in place when the chunk sits on
  // an even offset; otherwise copy the smallest possible range.
  const sampleCount = Math.floor((smpl.end - smpl.body) / 2);
  const sdtaBytes = bytes.subarray(smpl.body, smpl.end);
  const samples: Int16Array =
    smpl.body % 2 === 0
      ? new Int16Array(bytes.buffer, bytes.byteOffset + smpl.body, sampleCount)
      : new Int16Array(sdtaBytes.slice().buffer);

  const sampleHeaders: SampleHeader[] = [];
  for (let at = shdr.body; at + 46 <= shdr.end; at += 46) {
    const name = cString(view, at);
    if (name === 'EOS') break;
    sampleHeaders.push({
      start: view.getUint32(at + 20, true),
      end: view.getUint32(at + 24, true),
      loopStart: view.getUint32(at + 28, true),
      loopEnd: view.getUint32(at + 32, true),
      sampleRate: view.getUint32(at + 36, true) || 44100,
      rootKey: view.getUint8(at + 40),
      pitchCorrection: view.getInt8(at + 41),
    });
  }
  if (!sampleHeaders.length) throw new Error('That soundfont has no samples.');

  const presetHeaders: { name: string; bank: number; program: number; bag: number }[] = [];
  for (let at = phdr.body; at + 38 <= phdr.end; at += 38) {
    const name = cString(view, at);
    if (name === 'EOP') break;
    presetHeaders.push({
      name,
      bank: view.getUint16(at + 22, true),
      program: view.getUint16(at + 20, true),
      bag: view.getUint16(at + 24, true),
    });
  }
  if (!presetHeaders.length) throw new Error('That soundfont has no presets.');

  const instrumentHeaders: { name: string; bag: number }[] = [];
  for (let at = inst.body; at + 22 <= inst.end; at += 22) {
    const name = cString(view, at);
    if (name === 'EOI') break;
    instrumentHeaders.push({ name, bag: view.getUint16(at + 20, true) });
  }

  const bagCount = Math.floor((pbag.end - pbag.body) / 4);
  const instBagCount = Math.floor((ibag.end - ibag.body) / 4);
  const bagAt = (i: number) => pbag.body + Math.min(i, bagCount - 1) * 4;
  const instBagAt = (i: number) => ibag.body + Math.min(i, instBagCount - 1) * 4;

  /** Wave cache keyed by sample index plus the zone's sample offsets. */
  const waveCache = new Map<string, DlsWave>();
  const waveFor = (sampleId: number, startOffset: number, endOffset: number, loopStartOffset: number, loopEndOffset: number): DlsWave | null => {
    const header = sampleHeaders[sampleId];
    if (!header) return null;
    const key = `${sampleId}|${startOffset}|${endOffset}|${loopStartOffset}|${loopEndOffset}`;
    const cached = waveCache.get(key);
    if (cached) return cached;
    const start = Math.max(0, header.start + startOffset);
    const end = Math.min(samples.length, header.end + endOffset);
    if (end - start < 2) return null;
    const data = samples.subarray(start, end);
    const loopStart = Math.max(0, header.loopStart + loopStartOffset - start);
    const loopEnd = Math.min(data.length, header.loopEnd + loopEndOffset - start);
    const loopLength = loopEnd - loopStart;
    const wave: DlsWave = {
      data,
      sampleRate: header.sampleRate,
      unityNote: header.rootKey,
      fineTune: header.pitchCorrection,
      loopStart: loopLength > 8 ? loopStart : 0,
      loopLength: loopLength > 8 ? loopLength : 0,
      looped: loopLength > 8,
    };
    waveCache.set(key, wave);
    return wave;
  };

  const instruments = new Map<string, DlsInstrument>();

  for (let pi = 0; pi < presetHeaders.length; pi++) {
    const preset = presetHeaders[pi];
    const nextPresetBag = presetHeaders[pi + 1]?.bag ?? bagCount;
    const presetDefaults: Generator[] = [];

    for (let bag = preset.bag; bag < nextPresetBag; bag++) {
      const gens = zoneGenerators(view, pgen, bagAt(bag), bagAt(bag + 1));
      const instrumentIndex = genValue(gens, 41);
      if (instrumentIndex == null) {
        // A preset-level global zone: its generators apply to every zone after it.
        presetDefaults.push(...gens);
        continue;
      }
      const instrument = instrumentHeaders[instrumentIndex];
      if (!instrument) continue;
      const nextInstrumentBag = instrumentHeaders[instrumentIndex + 1]?.bag ?? instBagCount;
      const instrumentDefaults: Generator[] = [];
      const regions: DlsRegion[] = [];

      for (let ib = instrument.bag; ib < nextInstrumentBag; ib++) {
        const zone = zoneGenerators(view, igen, instBagAt(ib), instBagAt(ib + 1));
        const sampleId = genValue(zone, 53);
        if (sampleId == null) {
          instrumentDefaults.push(...zone);
          continue;
        }
        const all = [...presetDefaults, ...instrumentDefaults, ...zone];
        const [keyLow, keyHigh] = keyRange(all, 43, [0, 127]);
        const [velLow, velHigh] = keyRange(all, 44, [0, 127]);
        const mode = genValue(all, 54) ?? 0;
        const root = genValue(all, 58) ?? genValue(all, 39);
        const coarse = signed16(genValue(all, 51) ?? 0);
        const fine = signed16(genValue(all, 52) ?? 0);
        const startOffset =
          signed16(genValue(all, 0) ?? 0) + (signed16(genValue(all, 4) ?? 0) * 32768);
        const endOffset = signed16(genValue(all, 1) ?? 0) + (signed16(genValue(all, 12) ?? 0) * 32768);
        const loopStartOffset =
          signed16(genValue(all, 2) ?? 0) + (signed16(genValue(all, 45) ?? 0) * 32768);
        const loopEndOffset =
          signed16(genValue(all, 3) ?? 0) + (signed16(genValue(all, 50) ?? 0) * 32768);
        const wave = waveFor(sampleId, startOffset, endOffset, loopStartOffset, loopEndOffset);
        if (!wave) continue;
        if (mode !== 1 && mode !== 3) {
          wave.looped = false;
          wave.loopStart = 0;
          wave.loopLength = 0;
        }
        wave.unityNote = (root ?? wave.unityNote) - coarse;
        wave.fineTune = wave.fineTune + fine;
        regions.push({ keyLow, keyHigh, velLow, velHigh, wave });
      }

      if (!regions.length) continue;
      const drums = preset.bank === 128;
      const slot = drums ? `${DRUM_BANK}|0` : `${preset.bank}|${preset.program}`;
      const existing = instruments.get(slot);
      if (existing) existing.regions.push(...regions);
      else
        instruments.set(slot, {
          bank: drums ? DRUM_BANK : preset.bank,
          program: drums ? 0 : preset.program,
          regions,
        });
    }
  }

  if (!instruments.size) throw new Error('That soundfont has no playable instruments.');
  return { instruments };
}
