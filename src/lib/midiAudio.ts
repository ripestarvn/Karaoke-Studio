import type { MidiChannel, MidiNote } from '../types';
import { loadWindowsSoundfont, soundfontBridgeAvailable, type DlsRegion, type DlsSoundfont } from './dls';

export { soundfontBridgeAvailable };

/**
 * Render a MIDI file to audio with the soundfont that ships on Windows.
 *
 * The app never plays MIDI: an import stays a display/lyric source, and this
 * turns it into an ordinary WAV the normal audio engine can play and export.
 */

/** DLS marks the drum kit with the top bit of the bank. */
const DRUM_BANK = 0x80000000;

function findInstrument(font: DlsSoundfont, bank: number, program: number): DlsRegion[] | null {
  const order = [`${bank}|${program}`, `${bank}|0`, `0|${program}`, '0|0'];
  for (const key of order) {
    const found = font.instruments.get(key);
    if (found) return found.regions;
  }
  return null;
}

function pickRegion(regions: DlsRegion[], pitch: number, velocity: number): DlsRegion {
  const byKey = regions.filter((r) => pitch >= r.keyLow && pitch <= r.keyHigh);
  const pool = byKey.length ? byKey : regions;
  return (
    pool.find((r) => velocity >= r.velLow && velocity <= r.velHigh) ??
    pool.reduce((best, r) => (r.keyHigh - r.keyLow < best.keyHigh - best.keyLow ? r : best), pool[0])
  );
}

export interface MidiAudioResult {
  wav: Uint8Array;
  /** Length of the rendered audio in seconds. */
  duration: number;
  /** Notes that found a sample in the soundfont. */
  rendered: number;
}

/** Encode mono float samples as a 16-bit PCM WAV file. */
export function encodeWavPcm16(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(at + i, text.charCodeAt(i));
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return bytes;
}

/**
 * Mix every note of the song through the soundfont. Notes keep their channel
 * program, drum channel 10 uses the GM drum kit, and each note stops with a
 * short release so overlapping parts do not click.
 */
export function renderMidiToWav(
  notes: MidiNote[],
  channels: MidiChannel[],
  font: DlsSoundfont,
  songDuration: number,
  sampleRate = 44100,
): MidiAudioResult {
  const programs = new Map<number, number>();
  for (const channel of channels) programs.set(channel.channel, channel.program);

  const last = notes.reduce((max, n) => Math.max(max, n.end), 0);
  const span = Math.max(songDuration, last, 0.5) + 1.2;
  const total = Math.ceil(span * sampleRate);
  const mix = new Float32Array(total);
  let rendered = 0;

  for (const note of notes) {
    const velocity = Math.max(1, Math.min(127, Math.round(note.velocity ?? 100)));
    const drums = note.channel === 9;
    const regions = findInstrument(font, drums ? DRUM_BANK : 0, drums ? 0 : programs.get(note.channel) ?? 0);
    if (!regions) continue;
    const region = pickRegion(regions, note.pitch, velocity);
    const wave = region.wave;
    const count = wave.data.length;
    if (count < 2) continue;

    const ratio =
      Math.pow(2, (note.pitch - wave.unityNote) / 12 + wave.fineTune / 1200) * (wave.sampleRate / sampleRate);
    if (!Number.isFinite(ratio) || ratio <= 0) continue;

    const startFrame = Math.max(0, Math.floor(note.start * sampleRate));
    const heldFrames = Math.max(1, Math.ceil((note.end - note.start) * sampleRate));
    const release = Math.max(1, Math.floor(0.16 * sampleRate));
    const attack = Math.max(1, Math.floor(0.004 * sampleRate));
    const stopFrame = Math.min(total, startFrame + heldFrames + release);
    if (stopFrame <= startFrame) continue;

    const gain = Math.pow(velocity / 127, 1.4) * 0.3;
    const loopEnd = wave.loopStart + wave.loopLength;
    let pos = 0;
    for (let frame = startFrame; frame < stopFrame; frame++) {
      const index = pos | 0;
      const frac = pos - index;
      const a = wave.data[index] / 32768;
      const next = index + 1 < count ? wave.data[index + 1] / 32768 : a;
      let env = 1;
      const age = frame - startFrame;
      if (age < attack) env = (age + 1) / attack;
      const afterRelease = age - heldFrames;
      if (afterRelease > 0) env *= Math.max(0, 1 - afterRelease / release);
      if (env <= 0) break;
      mix[frame] += (a + (next - a) * frac) * gain * env;

      pos += ratio;
      if (wave.looped) {
        // Wrap in one step; a high ratio can jump several loop lengths at once.
        if (pos >= loopEnd) pos = wave.loopStart + ((pos - wave.loopStart) % wave.loopLength);
      } else if (pos >= count - 1) {
        break;
      }
    }
    rendered++;
  }

  // Only tame true overshoot: a quiet arrangement should stay quiet.
  let peak = 0;
  for (let i = 0; i < total; i++) peak = Math.max(peak, Math.abs(mix[i]));
  const scale = peak > 1 ? 1 / peak : 1;
  if (scale !== 1) for (let i = 0; i < total; i++) mix[i] *= scale;

  return { wav: encodeWavPcm16(mix, sampleRate), duration: total / sampleRate, rendered };
}

/**
 * Render an imported MIDI into a ready-to-load audio file, using the soundfont
 * that is installed on this Windows machine.
 */
export async function renderMidiAudioFile(
  song: { notes: MidiNote[]; channels: MidiChannel[]; duration: number },
  baseName: string,
): Promise<{ file: File; result: MidiAudioResult }> {
  const font = await loadWindowsSoundfont();
  const result = renderMidiToWav(song.notes, song.channels, font, song.duration);
  if (!result.rendered) throw new Error('No note in this file matched a soundfont instrument.');
  const file = new File([new Uint8Array(result.wav)], `${baseName}.wav`, { type: 'audio/wav' });
  return { file, result };
}
