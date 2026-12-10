import type { Line, Word } from '../types';
import { uid } from './utils';

const MAX_LINE = 8;

/** Split a line into word/syllable boxes with evenly distributed times. */
export function distributeWords(text: string, start: number, end: number): Word[] {
  const tokens = text.split(/(\s+)/).filter((t) => t.length > 0 && t.trim().length > 0);
  if (tokens.length === 0) return [];
  const dur = Math.max(0.05, end - start);
  const weights = tokens.map((t) => Math.max(1, t.length));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let cursor = start;
  const words: Word[] = [];
  tokens.forEach((token, i) => {
    const d = (weights[i] / totalW) * dur;
    words.push({ text: token, start: cursor, end: cursor + d });
    cursor += d;
  });
  return words;
}

/**
 * Locate each word inside the line text so an exporter can keep the characters
 * between them (spaces, punctuation). Returns null when the words no longer
 * match the text (the line was edited), and the caller falls back to joining
 * the words with spaces.
 */
export function alignWords(text: string, labels: string[]): { gaps: string[]; tail: string } | null {
  const gaps: string[] = [];
  let cursor = 0;
  for (const label of labels) {
    const at = text.indexOf(label, cursor);
    if (at < 0) return null;
    gaps.push(text.slice(cursor, at));
    cursor = at + label.length;
  }
  return { gaps, tail: text.slice(cursor) };
}

function makeLine(start: number, end: number, text: string, words: Word[] = []): Line {
  return {
    id: uid(),
    start: Math.max(0, start),
    end: Math.max(start + 0.05, end),
    text: text.replace(/\s+/g, ' ').trim(),
    words,
  };
}

export function sortLines(lines: Line[]): Line[] {
  return [...lines].sort((a, b) => a.start - b.start);
}

/**
 * Timed formats (SRT / LRC / TTML) already know when a line starts and ends.
 * Fill in per-syllable slots from that timing so the karaoke sweep and the
 * timeline work syllable by syllable instead of only per line.
 */
export function withSyllableWords(lines: Line[]): Line[] {
  return lines.map((line) => {
    if (line.words.length > 1) return line;
    const words = distributeWords(line.text, line.start, line.end);
    return words.length > 1 ? { ...line, words } : line;
  });
}

/* ------------------------------------------------------------------ SRT */

function tcToSeconds(v: string): number {
  const m = v.trim().match(/^(\d+):(\d{1,2}):(\d{1,2})(?:[.,](\d{1,3}))?$/);
  if (!m) return 0;
  const frac = m[4] ? Number(`0.${m[4].padEnd(3, '0')}`) : 0;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) + frac;
}

export function parseSRT(text: string): Line[] {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const lines: Line[] = [];
  for (const block of blocks) {
    const rows = block.split('\n').filter((r) => r.trim() !== '');
    if (rows.length === 0) continue;
    const timeRow = rows.find((r) => r.includes('-->'));
    if (!timeRow) continue;
    const [a, b] = timeRow.split('-->').map((s) => s.trim().split(/\s+/)[0]);
    const start = tcToSeconds(a);
    const end = tcToSeconds(b);
    const content = rows
      .filter((r) => r !== timeRow)
      .filter((r) => !/^\d+$/.test(r.trim()) || r !== rows[0])
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim();
    if (!content) continue;
    lines.push(makeLine(start, end, content));
  }
  return sortLines(lines);
}

/* ------------------------------------------------------------------ LRC */

function lrcTimeToSec(mm: string, ss: string, frac?: string): number {
  const f = frac ? Number(`0.${frac.padEnd(2, '0').slice(0, 2)}`) : 0;
  return Number(mm) * 60 + Number(ss) + f;
}

export function parseLRC(text: string): Line[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n');
  const tagRe = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
  const out: { start: number; text: string; words: Word[] }[] = [];

  for (const row of raw) {
    const stamps: number[] = [];
    let rest = row.trim();
    let m: RegExpMatchArray | null;
    while ((m = rest.match(tagRe))) {
      stamps.push(lrcTimeToSec(m[1], m[2], m[3]));
      rest = rest.slice(m[0].length);
    }
    if (stamps.length === 0) continue;
    const body = rest.trim();
    if (!body) continue;

    // Enhanced LRC: <mm:ss.xx> word
    const words: Word[] = [];
    const wordRe = /<(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?>/g;
    let wm: RegExpExecArray | null;
    let lastIndex = 0;
    let lastTime = stamps[0];
    const marks: { time: number; text: string }[] = [];
    while ((wm = wordRe.exec(body))) {
      const chunk = body.slice(lastIndex, wm.index).trim();
      if (chunk) marks.push({ time: lastTime, text: chunk });
      lastTime = lrcTimeToSec(wm[1], wm[2], wm[3]);
      lastIndex = wm.index + wm[0].length;
    }
    const tail = body.slice(lastIndex).trim();
    if (tail) marks.push({ time: lastTime, text: tail });

    const plain = body.replace(/<[^>]+>/g, '').trim();
    if (marks.length > 1) {
      marks.forEach((mk, i) => {
        const next = marks[i + 1]?.time ?? mk.time + 0.45;
        words.push({ text: mk.text, start: mk.time, end: Math.max(mk.time + 0.05, next) });
      });
    }
    for (const start of stamps) out.push({ start, text: plain, words: words.length ? words.map((w) => ({ ...w })) : [] });
  }

  out.sort((a, b) => a.start - b.start);
  return out.map((it, i) => {
    const next = out[i + 1];
    const end = next ? Math.max(it.start + 0.2, Math.min(next.start, it.start + MAX_LINE)) : it.start + 4;
    const words = it.words.map((w) => ({ ...w }));
    return makeLine(it.start, end, it.text, words);
  });
}

/* ----------------------------------------------------------------- TTML */

interface TtmlTiming {
  /** Frames per second, used by HH:MM:SS:FF and "NNf" offsets. */
  frameRate: number;
  /** Ticks per second, used by "NNt" offsets. */
  tickRate: number;
}

interface RawWord {
  text: string;
  start: number | null;
  end: number | null;
}

function localNameOf(el: Element): string {
  return (el.localName || el.tagName.split(':').pop() || el.tagName).toLowerCase();
}

/** Read an attribute even when the file prefixes it (tts:begin, ttp:frameRate…). */
function ttmlAttr(el: Element, name: string): string | null {
  const direct = el.getAttribute(name);
  if (direct != null) return direct;
  for (const a of Array.from(el.attributes)) {
    if ((a.localName || a.name.split(':').pop() || a.name) === name) return a.value;
  }
  return null;
}

function readTtmlTiming(doc: Document): TtmlTiming {
  const root = doc.documentElement;
  const readNum = (name: string, fallback: number) => {
    const raw = ttmlAttr(root, name);
    const n = raw ? Number(raw.trim().split(/\s+/)[0].replace(',', '.')) : NaN;
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  let frameRate = readNum('frameRate', 30);
  const mult = ttmlAttr(root, 'frameRateMultiplier');
  if (mult) {
    const [a, b] = mult.trim().split(/\s+/).map(Number);
    if (Number.isFinite(a) && Number.isFinite(b) && b > 0) frameRate *= a / b;
  }
  return { frameRate, tickRate: readNum('tickRate', 1) };
}

/**
 * TTML time expressions: clock time (HH:MM:SS.mmm, HH:MM:SS:FF, MM:SS.mmm)
 * and offset time (12s, 500ms, 25f, 100t). Frame/tick forms need the header
 * timing values, otherwise every time silently collapses to 0.
 */
function ttmlTimeToSec(value: string | null, timing: TtmlTiming): number | null {
  if (!value) return null;
  const s = value.trim();
  if (!s) return null;

  const offset = s.replace(',', '.').match(/^(-?\d+(?:\.\d+)?)(h|ms|m|s|f|t)$/i);
  if (offset) {
    const n = Number(offset[1]);
    if (!Number.isFinite(n)) return null;
    switch (offset[2].toLowerCase()) {
      case 'h':
        return n * 3600;
      case 'm':
        return n * 60;
      case 's':
        return n;
      case 'ms':
        return n / 1000;
      case 'f':
        return n / timing.frameRate;
      case 't':
        return n / timing.tickRate;
    }
  }

  const segs = s.split(/[:;]/).map((x) => x.trim().replace(',', '.'));
  const isNum = (x: string) => /^\d+(?:\.\d+)?$/.test(x);
  if (segs.length === 4 && segs.every(isNum)) {
    // SMPTE clock: HH:MM:SS:FF (or HH:MM:SS;FF drop-frame)
    return Number(segs[0]) * 3600 + Number(segs[1]) * 60 + Number(segs[2]) + Number(segs[3]) / timing.frameRate;
  }
  if (segs.length === 3 && segs.every(isNum)) {
    return Number(segs[0]) * 3600 + Number(segs[1]) * 60 + Number(segs[2]);
  }
  if (segs.length === 2 && segs.every(isNum)) {
    return Number(segs[0]) * 60 + Number(segs[1]);
  }
  const plain = Number(s.replace(',', '.'));
  return Number.isFinite(plain) ? plain : null;
}

function ttmlTimeAttr(el: Element, name: string, timing: TtmlTiming): number | null {
  return ttmlTimeToSec(ttmlAttr(el, name), timing);
}

/** Spans that hold actual text — nested spans would otherwise duplicate it. */
function leafSpans(p: Element): Element[] {
  const spans = Array.from(p.getElementsByTagName('*')).filter((el) => localNameOf(el) === 'span');
  return spans.filter(
    (sp) => !Array.from(sp.getElementsByTagName('*')).some((child) => localNameOf(child) === 'span'),
  );
}

export function parseTTML(text: string): Line[] {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new Error('Invalid TTML / XML file');
  }
  const timing = readTtmlTiming(doc);
  const all = Array.from(doc.getElementsByTagName('*'));
  const paragraphs = all.filter((el) => localNameOf(el) === 'p');

  interface Draft {
    start: number;
    end: number | null;
    text: string;
    words: RawWord[];
  }
  const drafts: Draft[] = [];

  for (const p of paragraphs) {
    let start = ttmlTimeAttr(p, 'begin', timing);
    if (start == null) {
      // Some exports keep the timing on a wrapping <div> instead of the <p>.
      let parent = p.parentElement;
      while (start == null && parent) {
        start = ttmlTimeAttr(parent, 'begin', timing);
        parent = parent.parentElement;
      }
    }
    const lineStart = Math.max(0, start ?? 0);

    let end = ttmlTimeAttr(p, 'end', timing);
    const dur = ttmlTimeAttr(p, 'dur', timing);
    if (end == null && dur != null) end = lineStart + dur;

    const rawWords: RawWord[] = [];
    for (const sp of leafSpans(p)) {
      const wordText = (sp.textContent ?? '').replace(/\s+/g, ' ').trim();
      if (!wordText) continue;
      const ws = ttmlTimeAttr(sp, 'begin', timing);
      const we = ttmlTimeAttr(sp, 'end', timing);
      const wd = ttmlTimeAttr(sp, 'dur', timing);
      rawWords.push({
        text: wordText,
        start: ws,
        end: we ?? (ws != null && wd != null ? ws + wd : null),
      });
    }

    const fullText = (p.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!fullText) continue;

    if (end == null) {
      const ends = rawWords.map((w) => w.end).filter((n): n is number => n != null);
      if (ends.length) end = Math.max(...ends);
    }

    // Some TTML files concatenate adjacent spans without spaces.
    const lineText = rawWords.length > 1 && !/\s/.test(fullText) ? rawWords.map((w) => w.text).join(' ') : fullText;
    drafts.push({ start: lineStart, end, text: lineText, words: rawWords });
  }

  drafts.sort((a, b) => a.start - b.start);
  const lines: Line[] = [];

  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    const nextStart = drafts[i + 1]?.start;
    const wordEnd = d.words.reduce((max, w) => Math.max(max, w.end ?? w.start ?? 0), 0);

    let lineEnd = d.end != null && d.end > d.start ? d.end : Math.max(d.start + 1, wordEnd);
    if (nextStart != null && lineEnd > nextStart + 0.001) {
      lineEnd = Math.max(d.start + 0.2, nextStart);
    }
    if (wordEnd > lineEnd) lineEnd = wordEnd;

    // Keep the per-syllable timing the file already carries; chain anything missing.
    let words: Word[] = [];
    const timed = d.words.length > 1 && d.words.some((w) => w.start != null || w.end != null);
    if (timed) {
      let cursor = d.start;
      words = d.words.map((w, wi) => {
        const st = w.start ?? (wi === 0 ? d.start : cursor);
        const en =
          w.end ??
          (wi + 1 < d.words.length && d.words[wi + 1].start != null
            ? (d.words[wi + 1].start as number)
            : st + Math.max(0.12, (lineEnd - st) / Math.max(1, d.words.length - wi)));
        cursor = Math.max(st, en);
        return { text: w.text, start: st, end: Math.max(st + 0.05, en) };
      });
      if (words.length < 2) words = [];
    }

    lines.push(makeLine(d.start, lineEnd, d.text, words));
  }

  return sortLines(lines);
}

/* ---------------------------------------------------------------- PLAIN */

export function parsePlainText(text: string): Line[] {
  const rows = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((r) => r.trim())
    .filter((r) => r.length > 0);
  return rows.map((r, i) => makeLine(i * 3, i * 3 + 2.6, r));
}

/* -------------------------------------------------------------- dispatch */

/**
 * KRC — Kugou karaoke lyrics, the format Sayatoo reads through ioKRC.
 * `[start,duration]` in ms, then `<offset,duration,0>syllable` per syllable.
 */
export function parseKRC(text: string): Line[] {
  const rows = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: Line[] = [];
  for (const row of rows) {
    const head = row.match(/^\s*\[(\d+),(\d+)\]\s*(.*)$/);
    if (!head) continue;
    const start = Number(head[1]) / 1000;
    const dur = Math.max(0.05, Number(head[2]) / 1000);
    const rest = head[3];

    const words: Word[] = [];
    let joined = '';
    const wordRe = /<(\d+),(\d+)(?:,[-\d]+)?>([^<]*)/g;
    let wm: RegExpExecArray | null;
    while ((wm = wordRe.exec(rest))) {
      const ws = start + Number(wm[1]) / 1000;
      const wd = Math.max(0.02, Number(wm[2]) / 1000);
      const wt = wm[3];
      joined += wt;
      if (wt.trim()) words.push({ text: wt, start: ws, end: ws + wd });
    }
    const plain = (words.length ? joined : rest.replace(/<[^>]*>/g, ''))
      .replace(/\s+/g, ' ')
      .trim();
    if (!plain) continue;
    lines.push(makeLine(start, start + dur, plain, words.length > 1 ? words : []));
  }
  // Some tools save plain LRC under a .krc name.
  if (!lines.length) return parseLRC(text);
  return sortLines(lines);
}

export function parseLyricsFile(name: string, content: string): Line[] {
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (ext === 'srt') return withSyllableWords(parseSRT(content));
  if (ext === 'lrc') return withSyllableWords(parseLRC(content));
  if (ext === 'krc') return withSyllableWords(parseKRC(content));
  if (ext === 'ttml' || ext === 'xml' || ext === 'dfxp') return withSyllableWords(parseTTML(content));
  if (ext === 'txt') return parsePlainText(content);
  // Sniff
  if (/\[\d+,\d+\]</.test(content.slice(0, 4000))) return withSyllableWords(parseKRC(content));
  if (content.includes('-->')) return withSyllableWords(parseSRT(content));
  if (/<tt[\s>]/.test(content.slice(0, 2000))) return withSyllableWords(parseTTML(content));
  if (/\[\d{1,3}:\d{1,2}/.test(content)) return withSyllableWords(parseLRC(content));
  return parsePlainText(content);
}
