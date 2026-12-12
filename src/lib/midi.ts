import type { Line, MidiChannel, MidiNote, Word } from '../types';
import { arrangeRows, uid } from './utils';

/* ------------------------------------------------------------------ text */

/**
 * Characters that only appear when UTF-8 bytes were read as Windows-1252
 * ("Tiáº¿ng Viá»‡t"), used to score a possible repair.
 */
const MOJIBAKE = /Ã|Â|â€|áº|á»|Ä‘|ðŸ|á»|áº/g;

function mojibakeScore(s: string): number {
  return (s.match(MOJIBAKE) || []).length;
}

/** Windows-1252 code points in 0x80-0x9F that are not Latin-1. */
const CP1252_BYTES: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86,
  0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c,
  0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95,
  0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b,
  0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
};

/**
 * Undo "UTF-8 read as Windows-1252": turn the string back into bytes and read
 * them as UTF-8 again. Only applied when that clearly removes mojibake.
 */
export function repairMojibake(s: string): string {
  if (!s || mojibakeScore(s) === 0) return s;
  const bytes: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0) ?? 0;
    if (cp <= 0xff) bytes.push(cp);
    else if (CP1252_BYTES[cp] != null) bytes.push(CP1252_BYTES[cp]);
    else return s;
  }
  try {
    const fixed = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
    return mojibakeScore(fixed) < mojibakeScore(s) ? fixed : s;
  } catch {
    return s;
  }
}

/** Combining marks used by Windows-1258 for the Vietnamese tone marks. */
const COMBINING = new RegExp('[' + [0x300, 0x301, 0x302, 0x303, 0x306, 0x309, 0x31b, 0x323].map((code) => String.fromCharCode(code)).join('') + ']');

/**
 * Vietnamese karaoke MIDI files from the 2000s store lyrics in Windows-1258:
 * the base letter (`ô`, `ă`, `đ`) plus one combining mark for the tone, e.g.
 * `Nuô` + U+0301 + `t` for "Nuốt". Read them and put the accents back on the
 * letter (NFC) so the text is real Unicode Vietnamese.
 */
function decodeVietnamese1258(bytes: Uint8Array): string | null {
  try {
    const raw = new TextDecoder('windows-1258').decode(bytes);
    if (!COMBINING.test(raw)) return null;
    const composed = raw.normalize('NFC');
    // Leftover marks mean these bytes were never Vietnamese-1258.
    return COMBINING.test(composed) ? null : composed;
  } catch {
    return null;
  }
}

/**
 * Decode a lyric file / MIDI meta string whose encoding is unknown: BOMs first,
 * then strict UTF-8, then the legacy Vietnamese code page (Windows-1258), then
 * Windows-1252 with a mojibake repair pass.
 */
export function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  try {
    // Valid UTF-8 can still be double-encoded (UTF-8 read as Latin-1 once), so
    // the repair pass runs here too.
    return repairMojibake(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    const vietnamese = decodeVietnamese1258(bytes);
    if (vietnamese) return vietnamese;
    return repairMojibake(new TextDecoder('windows-1252').decode(bytes));
  }
}

/* ----------------------------------------------------------------- parse */

interface RawNote {
  startTick: number;
  endTick: number;
  pitch: number;
  velocity: number;
  channel: number;
  track: number;
}

interface RawLyric {
  tick: number;
  text: string;
  track: number;
  kind: number;
}

/** How one MIDI track stores its text. */
type TrackEncoding = 'utf-8' | 'windows-1258' | 'windows-1252';

/** Decide the text encoding for a whole track, not one short event. */
function detectTrackEncoding(bytes: Uint8Array): TrackEncoding {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return 'utf-8';
  } catch {
    return decodeVietnamese1258(bytes) ? 'windows-1258' : 'windows-1252';
  }
}

/** Decode one text event with the encoding chosen for its track. */
function decodeEventText(bytes: Uint8Array, encoding: TrackEncoding): string {
  if (encoding === 'utf-8') {
    return repairMojibake(new TextDecoder('utf-8').decode(bytes));
  }
  if (encoding === 'windows-1258') {
    return new TextDecoder('windows-1258').decode(bytes);
  }
  return repairMojibake(new TextDecoder('windows-1252').decode(bytes));
}

export interface ParsedMidi {
  ticksPerQuarter: number;
  duration: number;
  notes: MidiNote[];
  channels: MidiChannel[];
  /** First tempo of the song (beats per minute). */
  bpm: number;
  /** Beats per bar from the time signature meta event (4 when absent). */
  beatsPerBar: number;
  /** Note value that counts as one beat (4 = quarter note). */
  beatUnit: number;
  /** Lyric/text meta events in playback order. */
  lyrics: { time: number; text: string; track: number }[];
  /** Channel the melody most likely lives on. */
  defaultChannel: number;
}

class Reader {
  readonly data: Uint8Array;
  pos = 0;
  constructor(data: Uint8Array) {
    this.data = data;
  }
  more(): boolean {
    return this.pos < this.data.length;
  }
  u8(): number {
    if (this.pos >= this.data.length) throw new Error('truncated MIDI');
    return this.data[this.pos++];
  }
  u16(): number {
    return (this.u8() << 8) | this.u8();
  }
  u32(): number {
    return ((this.u8() << 24) | (this.u8() << 16) | (this.u8() << 8) | this.u8()) >>> 0;
  }
  bytes(n: number): Uint8Array {
    if (this.pos + n > this.data.length) throw new Error('truncated MIDI');
    const slice = this.data.subarray(this.pos, this.pos + n);
    this.pos += n;
    return slice;
  }
  vlq(): number {
    let value = 0;
    for (let i = 0; i < 4; i++) {
      const b = this.u8();
      value = (value << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) return value >>> 0;
    }
    return value >>> 0;
  }
}

const ascii = (b: Uint8Array) => String.fromCharCode(...b);

/** Parse a Standard MIDI File (.mid) or karaoke MIDI (.kar). */
export function parseMidi(input: ArrayBuffer | Uint8Array): ParsedMidi {
  const data = input instanceof Uint8Array ? input : new Uint8Array(input);
  const r = new Reader(data);
  if (ascii(r.bytes(4)) !== 'MThd') throw new Error('Not a MIDI file');
  const headerLen = r.u32();
  const division = (() => {
    r.u16(); // format
    r.u16(); // track count
    return r.u16();
  })();
  r.pos = 8 + headerLen;

  const smpte = (division & 0x8000) !== 0;
  const fps = smpte ? 256 - (division >> 8) : 0;
  const ticksPerFrame = smpte ? division & 0xff : 0;
  const ticksPerQuarter = smpte ? 0 : division || 480;
  const ticksPerSecond = smpte ? Math.max(1, fps * ticksPerFrame) : 0;

  const tempos: { tick: number; usPerQuarter: number }[] = [];
  let beatsPerBar = 4;
  let beatUnit = 4;
  const rawNotes: RawNote[] = [];
  const rawLyrics: RawLyric[] = [];
  const trackNames: string[] = [];
  const trackChannels: Set<number>[] = [];
  const programs = new Array<number>(16).fill(0);
  const programTracks: Set<number>[] = Array.from({ length: 16 }, () => new Set<number>());
  const lyricTracks = new Set<number>();
  /** Text events are decoded after the whole track is read, because one event
   * can hold a single byte (a lone Vietnamese letter) and only the stream as a
   * whole shows the encoding. */
  const pendingText: { tick: number; payload: Uint8Array; track: number; kind: number }[] = [];
  const trackBytes = new Map<number, Uint8Array[]>();

  let trackIndex = 0;
  /** A broken track still yields the lyrics and notes read before the damage. */
  while (r.more()) {
    if (r.pos + 8 > data.length) break;
    const id = ascii(r.bytes(4));
    const len = r.u32();
    const end = Math.min(data.length, r.pos + len);
    if (id !== 'MTrk') {
      r.pos = end;
      continue;
    }
    const t = trackIndex++;
    const channels = new Set<number>();
    trackChannels[t] = channels;
    trackNames[t] = '';
    let tick = 0;
    let status = 0;
    const open = new Map<string, { tick: number; velocity: number }>();

    try {
    while (r.pos < end) {
      tick += r.vlq();
      if (r.pos >= end) break;
      let byte = r.u8();
      if (byte < 0x80) {
        // Running status: the byte was the first data byte.
        r.pos--;
        byte = status;
      } else {
        status = byte;
      }
      if (byte === 0xff) {
        const type = r.u8();
        const mlen = r.vlq();
        const payload = r.bytes(Math.min(mlen, end - r.pos));
        if (type === 0x51 && payload.length >= 3) {
          tempos.push({ tick, usPerQuarter: (payload[0] << 16) | (payload[1] << 8) | payload[2] });
        } else if (type === 0x58 && payload.length >= 2) {
          beatsPerBar = payload[0] || 4;
          beatUnit = Math.pow(2, payload[1]) || 4;
        } else if ((type === 0x01 || type === 0x05 || type === 0x03) && payload.length) {
          pendingText.push({ tick, payload, track: t, kind: type });
          const parts = trackBytes.get(t);
          if (parts) parts.push(payload);
          else trackBytes.set(t, [payload]);
          if (type === 0x05) lyricTracks.add(t);
        }
      } else if (byte === 0xf0 || byte === 0xf7) {
        const slen = r.vlq();
        r.pos += Math.min(slen, end - r.pos);
      } else if (byte >= 0xf1) {
        break; // stray system message: stop this track rather than guess lengths
      } else {
        const type = byte & 0xf0;
        const channel = byte & 0x0f;
        if (type === 0x80 || type === 0x90) {
          const pitch = r.u8();
          const velocity = r.u8();
          const key = `${channel}:${pitch}`;
          if (type === 0x90 && velocity > 0) {
            channels.add(channel);
            open.set(key, { tick, velocity });
          } else {
            const note = open.get(key);
            if (note) {
              open.delete(key);
              rawNotes.push({
                startTick: note.tick,
                endTick: Math.max(note.tick + 1, tick),
                pitch,
                velocity: note.velocity,
                channel,
                track: t,
              });
            }
          }
        } else if (type === 0xc0) {
          const program = r.u8();
          programs[channel] = program;
          programTracks[channel].add(t);
        } else if (type === 0xd0) {
          r.u8();
        } else {
          r.pos += 2;
        }
      }
    }
    } catch {
      // A damaged track ends early; keep the lyrics and notes read so far.
    }
    // A note still held when the track ends stops at the last tick.
    for (const [key, note] of open) {
      const [channel, pitch] = key.split(':').map(Number);
      rawNotes.push({
        startTick: note.tick,
        endTick: Math.max(note.tick + 1, tick),
        pitch,
        velocity: note.velocity,
        channel,
        track: t,
      });
    }
    r.pos = end;
  }

  /* text ------------------------------------------------------------ */

  // One encoding per track: the old Vietnamese banks store one byte per
  // character, so a lone 0xFD is "ư" in Windows-1258 but "ý" in Windows-1252.
  const encodings = new Map<number, TrackEncoding>();
  for (const [track, parts] of trackBytes) {
    const total = parts.reduce((n, p) => n + p.length, 0);
    const all = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
      all.set(part, at);
      at += part.length;
    }
    encodings.set(track, detectTrackEncoding(all));
  }
  for (const event of pendingText) {
    const text = decodeEventText(event.payload, encodings.get(event.track) ?? 'windows-1252')
      .split(String.fromCharCode(0))
      .join('');
    if (event.kind === 0x03) {
      trackNames[event.track] = text.trim();
    } else if (text.length) {
      rawLyrics.push({ tick: event.tick, text, track: event.track, kind: event.kind });
    }
  }

  /* tempo map -------------------------------------------------------- */

  if (!tempos.length) tempos.push({ tick: 0, usPerQuarter: 500000 });
  tempos.sort((a, b) => a.tick - b.tick);
  const segments = [{ tick: tempos[0].tick, second: 0, usPerQuarter: tempos[0].usPerQuarter }];
  for (let i = 1; i < tempos.length; i++) {
    const prev = segments[segments.length - 1];
    const gap = tempos[i].tick - prev.tick;
    segments.push({
      tick: tempos[i].tick,
      second: prev.second + (gap * prev.usPerQuarter) / (1e6 * ticksPerQuarter),
      usPerQuarter: tempos[i].usPerQuarter,
    });
  }
  const tickToSec = (tick: number): number => {
    if (smpte) return tick / ticksPerSecond;
    let seg = segments[0];
    for (const s of segments) if (s.tick <= tick) seg = s;
    return seg.second + ((tick - seg.tick) * seg.usPerQuarter) / (1e6 * ticksPerQuarter);
  };

  /* notes and channels ----------------------------------------------- */

  const notes: MidiNote[] = rawNotes
    .map((n) => {
      const start = tickToSec(n.startTick);
      const end = Math.max(start + 0.04, tickToSec(n.endTick));
      return { start, end, pitch: n.pitch, channel: n.channel, velocity: n.velocity };
    })
    .sort((a, b) => a.start - b.start);
  const duration = notes.reduce((max, n) => Math.max(max, n.end), 0);

  const channelTrackName = new Map<number, string>();
  for (const n of rawNotes) {
    if (!channelTrackName.has(n.channel) && trackNames[n.track]) {
      channelTrackName.set(n.channel, trackNames[n.track]);
    }
  }
  const counts = new Map<number, number>();
  for (const n of notes) counts.set(n.channel, (counts.get(n.channel) || 0) + 1);
  const channels: MidiChannel[] = [...counts.entries()]
    .map(([channel, noteCount]) => ({
      channel,
      notes: noteCount,
      name: channelTrackName.get(channel) || `${['Piano', 'Chromatic', 'Organ', 'Guitar', 'Bass', 'Strings', 'Ensemble', 'Brass', 'Reed', 'Pipe', 'Synth Lead', 'Synth Pad', 'Synth FX', 'Ethnic', 'Percussive', 'Sound FX'][Math.floor(programs[channel] / 8)] || 'Channel'} ${channel + 1}`,
      program: programs[channel],
      instrument: instrumentName(programs[channel], channel),
    }))
    .sort((a, b) => b.notes - a.notes);

  // The melody is normally the busiest melodic channel; drums (channel 10)
  // and near-silent channels are poor defaults.
  const lyricChannel = (() => {
    for (const n of rawNotes) if (lyricTracks.has(n.track)) return n.channel;
    return null;
  })();
  const melodic = channels.filter((c) => c.channel !== 9);
  const defaultChannel =
    lyricChannel != null && counts.has(lyricChannel) && lyricChannel !== 9
      ? lyricChannel
      : (melodic[0] ?? channels[0])?.channel ?? 0;

  const lyricKindPreferred = rawLyrics.some((l) => l.kind === 0x05);
  const lyrics = rawLyrics
    .filter((l) => !lyricKindPreferred || l.kind === 0x05)
    .sort((a, b) => a.tick - b.tick || a.track - b.track)
    .map((l) => ({ time: tickToSec(l.tick), text: l.text, track: l.track }));

  const bpm = Math.round(60000000 / (tempos[0]?.usPerQuarter || 500000));

  return { ticksPerQuarter, duration, notes, channels, bpm, beatsPerBar, beatUnit, lyrics, defaultChannel };
}

/* --------------------------------------------------------------- lyrics */

interface Syllable {
  text: string;
  start: number;
}

/**
 * Build timed words from KAR lyric events.
 *
 * Files differ in how they pack the text: some send one whole word or syllable
 * per event, while the old Vietnamese collections send one character per event.
 * Joining every event first and then splitting on spaces / "\/" / line breaks
 * ("\\" or a real newline) handles both.
 */
function splitLyricTokens(events: { time: number; text: string }[]): (Syllable | 'break')[] {
  const tokens: (Syllable | 'break')[] = [];
  let word = '';
  let wordStart = 0;

  const flush = () => {
    if (!word) return;
    // Compose a base letter and a tone mark that arrived in separate events.
    tokens.push({ text: word.normalize('NFC'), start: wordStart });
    word = '';
  };

  for (const ev of events) {
    const clean = ev.text.split(String.fromCharCode(0)).join('');
    // KAR files put an @KMIDI header and @T/@I/@V fields in text events too;
    // they are metadata, not lyrics.
    if (!clean || clean.trimStart().startsWith('@')) continue;
    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (ch === '\r') continue;
      if (ch === '\n' || ch === '\\') {
        flush();
        tokens.push('break');
        continue;
      }
      // Old Vietnamese banks use "/" where the KAR spec uses "\\": a line end.
      if (ch === '/') {
        flush();
        tokens.push('break');
        continue;
      }
      if (ch === ' ' || ch === String.fromCharCode(9)) {
        flush();
        continue;
      }
      if (!word) wordStart = ev.time;
      word += ch;
    }
  }
  flush();
  return tokens;
}

/** General MIDI program names, in program order (0 = Acoustic Grand Piano). */
export const GM_INSTRUMENTS = [
  'Acoustic Grand Piano', 'Bright Acoustic Piano', 'Electric Grand Piano', 'Honky-tonk Piano',
  'Electric Piano 1', 'Electric Piano 2', 'Harpsichord', 'Clavi',
  'Celesta', 'Glockenspiel', 'Music Box', 'Vibraphone', 'Marimba', 'Xylophone', 'Tubular Bells', 'Dulcimer',
  'Drawbar Organ', 'Percussive Organ', 'Rock Organ', 'Church Organ', 'Reed Organ', 'Accordion', 'Harmonica', 'Tango Accordion',
  'Acoustic Guitar (nylon)', 'Acoustic Guitar (steel)', 'Electric Guitar (jazz)', 'Electric Guitar (clean)',
  'Electric Guitar (muted)', 'Overdriven Guitar', 'Distortion Guitar', 'Guitar Harmonics',
  'Acoustic Bass', 'Electric Bass (finger)', 'Electric Bass (pick)', 'Fretless Bass',
  'Slap Bass 1', 'Slap Bass 2', 'Synth Bass 1', 'Synth Bass 2',
  'Violin', 'Viola', 'Cello', 'Contrabass', 'Tremolo Strings', 'Pizzicato Strings', 'Orchestral Harp', 'Timpani',
  'String Ensemble 1', 'String Ensemble 2', 'Synth Strings 1', 'Synth Strings 2',
  'Choir Aahs', 'Voice Oohs', 'Synth Voice', 'Orchestra Hit',
  'Trumpet', 'Trombone', 'Tuba', 'Muted Trumpet', 'French Horn', 'Brass Section', 'Synth Brass 1', 'Synth Brass 2',
  'Soprano Sax', 'Alto Sax', 'Tenor Sax', 'Baritone Sax', 'Oboe', 'English Horn', 'Bassoon', 'Clarinet',
  'Piccolo', 'Flute', 'Recorder', 'Pan Flute', 'Blown Bottle', 'Shakuhachi', 'Whistle', 'Ocarina',
  'Lead 1 (square)', 'Lead 2 (sawtooth)', 'Lead 3 (calliope)', 'Lead 4 (chiff)',
  'Lead 5 (charang)', 'Lead 6 (voice)', 'Lead 7 (fifths)', 'Lead 8 (bass + lead)',
  'Pad 1 (new age)', 'Pad 2 (warm)', 'Pad 3 (polysynth)', 'Pad 4 (choir)',
  'Pad 5 (bowed)', 'Pad 6 (metallic)', 'Pad 7 (halo)', 'Pad 8 (sweep)',
  'FX 1 (rain)', 'FX 2 (soundtrack)', 'FX 3 (crystal)', 'FX 4 (atmosphere)',
  'FX 5 (brightness)', 'FX 6 (goblins)', 'FX 7 (echoes)', 'FX 8 (sci-fi)',
  'Sitar', 'Banjo', 'Shamisen', 'Koto', 'Kalimba', 'Bag pipe', 'Fiddle', 'Shanai',
  'Tinkle Bell', 'Agogo', 'Steel Drums', 'Woodblock', 'Taiko Drum', 'Melodic Tom', 'Synth Drum', 'Reverse Cymbal',
  'Guitar Fret Noise', 'Breath Noise', 'Seashore', 'Bird Tweet', 'Telephone Ring', 'Helicopter', 'Applause', 'Gunshot',
];

/** Instrument name for a program number, with the drums channel named too. */
export function instrumentName(program: number, channel?: number): string {
  if (channel === 9) return 'Drum Kit';
  const p = Math.max(0, Math.min(127, Math.round(program) || 0));
  return GM_INSTRUMENTS[p] ?? `Program ${p}`;
}

/**
 * Name to show for a channel. Old saved projects carry no instrument name, so
 * it is derived from the program number instead of falling back to the track
 * name, which is usually the song title.
 */
export function channelInstrument(channel: { program: number; channel: number; instrument?: string }): string {
  return channel.instrument || instrumentName(channel.program, channel.channel);
}

/**
 * Turn KAR lyric meta events into timed lyric lines, wrapping long lines at
 * word boundaries because many .kar files never send a line break.
 */
export function midiLyricsToLines(
  events: { time: number; text: string }[],
  maxChars = 42,
): Line[] {
  const tokens = splitLyricTokens(events);

  // Group words into lines: explicit breaks first, then a width limit.
  const groups: Syllable[][] = [];
  let current: Syllable[] = [];
  const flush = () => {
    if (current.length) groups.push(current);
    current = [];
  };
  for (const token of tokens) {
    if (token === 'break') {
      flush();
      continue;
    }
    // Wrap before the word that would overflow, so lines stay under maxChars.
    const width = current.reduce((n, s) => n + s.text.length, Math.max(0, current.length - 1));
    if (current.length > 0 && width + 1 + token.text.length > maxChars) flush();
    current.push(token);
  }
  flush();

  const lines: Line[] = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const group = groups[gi];
    let text = '';
    for (const syl of group) text += (text ? ' ' : '') + syl.text;
    if (!text.trim()) continue;

    const start = group[0].start;
    let end = group[group.length - 1].start + 0.6;
    const nextStart = groups[gi + 1]?.[0]?.start;
    if (nextStart != null && nextStart > start + 0.15) end = Math.min(nextStart - 0.02, start + 8);
    if (end <= start) end = start + 0.6;

    const words: Word[] = group.map((syl, i) => {
      const wStart = Math.max(start, syl.start);
      const wEnd = i + 1 < group.length ? Math.max(wStart + 0.05, group[i + 1].start) : Math.max(wStart + 0.1, end);
      return { text: syl.text, start: wStart, end: wEnd };
    });

    lines.push({ id: uid(), start, end, text: text.replace(/\s+/g, ' ').trim(), words: words.length > 1 ? words : [] });
  }
  return arrangeRows(lines);
}

/** True when a lyric event stream is present in the file. */
export function midiHasLyrics(song: ParsedMidi): boolean {
  return song.lyrics.some((l) => l.text.trim().length > 0);
}
