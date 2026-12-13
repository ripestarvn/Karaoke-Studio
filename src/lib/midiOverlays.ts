import { channelInstrument } from './midi';
import { midiViewOf, type Project, type Style } from '../types';

/** Key range of the tiny keyboard on the channel card (C2 - C7). */
const KEY_LO = 36;
const KEY_HI = 96;
const BLACK = new Set([1, 3, 6, 8, 10]);

const cardScale = (style: Style): number => Math.max(0.4, Math.min(3, style.midiVisScale ?? 1));
const baseScale = (style: Style): number => Math.max(0.4, style.width / 1920);

/* ------------------------------------------------------- MIDI visualizer */

interface VisualizerRow {
  channel: number;
  y: number;
}

export interface VisualizerBox {
  x: number;
  y: number;
  w: number;
  h: number;
  headH: number;
  rowH: number;
  pad: number;
  /** Left edge and width of the little keyboard on each row. */
  keyX: number;
  keyW: number;
  rows: VisualizerRow[];
}

/**
 * Where the channel card sits, in project pixels. Position and size come from
 * the project style, so the same card looks the same on 720p and on 4K.
 */
export function midiVisualizerBox(project: Project): VisualizerBox {
  const style = project.style;
  const s = baseScale(style);
  const scale = cardScale(style);
  const pad = 12 * s * scale;
  const headH = 38 * s * scale;
  const rowH = 32 * s * scale;
  const gap = 6 * s * scale;
  const w = 660 * s * scale;
  const x = style.midiVisX ?? 24 * s;
  const y = style.midiVisY ?? 24 * s;
  const channels = [...(project.midi?.channels ?? [])].sort((a, b) => a.channel - b.channel);
  const rows: VisualizerRow[] = channels.map((c, i) => ({
    channel: c.channel,
    y: y + headH + pad + i * (rowH + gap),
  }));
  const bodyH = pad * 2 + Math.max(1, channels.length) * (rowH + gap);
  const h = headH + bodyH + 26 * s * scale;
  const keyW = w * 0.46;
  const keyX = x + w - pad - keyW;
  return { x, y, w, h, headH, rowH, pad, keyX, keyW, rows };
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** A one-row piano keyboard that lights up the notes sounding right now. */
function drawKeyStrip(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  active: Set<number>,
  dimmed: boolean,
): void {
  const whites = (() => {
    let n = 0;
    for (let p = KEY_LO; p <= KEY_HI; p++) if (!BLACK.has(p % 12)) n++;
    return Math.max(1, n);
  })();
  const kw = w / whites;
  const whiteBefore = (pitch: number): number => {
    let n = 0;
    for (let p = KEY_LO; p < pitch; p++) if (!BLACK.has(p % 12)) n++;
    return n;
  };
  ctx.save();
  ctx.fillStyle = '#101010';
  ctx.fillRect(x, y, w, h);
  let i = 0;
  for (let p = KEY_LO; p <= KEY_HI; p++) {
    if (BLACK.has(p % 12)) continue;
    ctx.fillStyle = dimmed ? '#4a4a4a' : active.has(p) ? accent : '#e9e5e5';
    ctx.fillRect(x + i * kw + 0.5, y, Math.max(1, kw - 1), h);
    i++;
  }
  for (let p = KEY_LO; p <= KEY_HI; p++) {
    if (!BLACK.has(p % 12)) continue;
    const kx = x + whiteBefore(p) * kw - kw * 0.32;
    ctx.fillStyle = dimmed ? '#2a2a2a' : active.has(p) ? accent : '#080808';
    ctx.fillRect(kx, y, Math.max(1, kw * 0.64), h * 0.62);
  }
  ctx.restore();
}

/** Channel card: one row per MIDI channel, with its instrument and keyboard. */
export function drawMidiVisualizer(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
): void {
  const midi = project.midi;
  if (!midi) return;
  const style = project.style;
  const s = baseScale(style) * cardScale(style);
  const box = midiVisualizerBox(project);
  const { x, y, w, h, headH, rowH, pad, keyX, keyW } = box;
  const accent = style.midiVisAccent || '#8b0d13';
  const opacity = Math.max(0.2, Math.min(1, style.midiVisOpacity ?? 1));
  const font = (size: number, weight = 600) =>
    `${weight} ${Math.max(8, Math.round(size * s))}px "Segoe UI", Arial, sans-serif`;
  const muted = midi.muted ?? [];

  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 6 * s;
  roundRect(ctx, x, y, w, h, 10 * s);
  ctx.fillStyle = '#161012';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.globalAlpha = opacity;
  // Title bar, like the mixer window of the reference app.
  ctx.save();
  roundRect(ctx, x, y, w, headH, 10 * s);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.fillRect(x, y, w, headH);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(18, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('MIDI Visualizer', x + pad, y + headH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  ctx.font = font(12, 500);
  ctx.textAlign = 'right';
  ctx.fillText('Instruments', x + w - pad, y + headH / 2);

  for (const row of box.rows) {
    const channel = midi.channels.find((c) => c.channel === row.channel);
    if (!channel) continue;
    const isMuted = muted.includes(channel.channel);
    const active = new Set<number>();
    let count = 0;
    for (const note of midi.notes) {
      if (note.channel !== channel.channel) continue;
      if (note.start <= time && note.end > time) {
        active.add(note.pitch);
        count++;
      }
    }
    const barH = Math.min(rowH * 0.7, (10 + Math.min(4, count) * 7) * s);

    ctx.save();
    roundRect(ctx, x + pad, row.y, w - pad * 2, rowH, 6 * s);
    ctx.fillStyle = isMuted ? '#242424' : '#000000';
    ctx.fill();
    ctx.strokeStyle = isMuted ? '#444444' : 'rgba(255,255,255,0.16)';
    ctx.lineWidth = Math.max(1, 1.2 * s);
    ctx.stroke();
    ctx.restore();

    const barX = x + pad + 5 * s;
    ctx.fillStyle = isMuted || count === 0 ? '#4a4a4a' : '#34d6c4';
    ctx.fillRect(barX, row.y + rowH - 3 * s - barH, 4 * s, barH);

    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = isMuted ? '#8a8a8a' : 'rgba(255,255,255,0.75)';
    ctx.font = font(11, 700);
    ctx.fillText(String(channel.channel + 1), barX + 10 * s, row.y + rowH / 2);

    // Instrument name first: the track name in most Vietnamese .mid files is
    // the song title, which says nothing about the sound.
    const label = channelInstrument(channel);
    ctx.fillStyle = isMuted ? '#8a8a8a' : '#ffffff';
    ctx.font = font(13, 600);
    const labelX = barX + 32 * s;
    let text = label;
    const room = keyX - labelX - 10 * s;
    while (text.length > 3 && ctx.measureText(text).width > room) text = text.slice(0, -2);
    if (text !== label) text += '…';
    ctx.fillText(text, labelX, row.y + rowH / 2);

    drawKeyStrip(
      ctx,
      keyX,
      row.y + 4 * s,
      keyW,
      rowH - 8 * s,
      isMuted ? '#555555' : accent === '#8b0d13' ? '#ff3caa' : accent,
      active,
      isMuted,
    );
  }

  const bpm = midi.bpm || 120;
  const beats = midi.beatsPerBar || 4;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = font(13, 500);
  ctx.textAlign = 'center';
  ctx.fillText(`${bpm}BPM · ${beats}/4 · Speed: 100%`, x + w / 2, y + h - 15 * s);

  if (!box.rows.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = font(13, 500);
    ctx.textAlign = 'left';
    ctx.fillText('No MIDI channels', x + pad, y + headH + pad + 14 * s);
  }
  ctx.restore();
}

/**
 * Hit test for the channel card, in project pixels. Returns the channel the
 * point lands on, so a click in the preview mutes or unmutes that channel.
 */
export function midiVisualizerHit(project: Project, x: number, y: number): number | null {
  if (!project.midi) return null;
  const box = midiVisualizerBox(project);
  if (x < box.x || x > box.x + box.w || y < box.y || y > box.y + box.h) return null;
  for (const row of box.rows) {
    if (y >= row.y && y <= row.y + box.rowH) return row.channel;
  }
  return null;
}

/* ------------------------------------------------------------ piano roll */

/** Frame of the piano roll, in project pixels. */
export function pianoRollBox(project: Project): GuideRect {
  const style = project.style;
  const x = style.midiRollX ?? Math.round(style.width * 0.05);
  const y = style.midiRollY ?? Math.round(style.height * 0.57);
  const w = style.midiRollW ?? Math.round(style.width * 0.9);
  const h = style.midiRollH ?? Math.round(style.height * 0.28);
  return { x, y, w: Math.max(160, w), h: Math.max(80, h) };
}

/** One fixed colour per MIDI channel, so an instrument keeps its colour. */
export function channelColour(channel: number): string {
  const hue = (channel * 47 + 8) % 360;
  return `hsl(${hue}, 78%, 60%)`;
}

/**
 * Scrolling piano roll of every unmuted channel: time runs left to right, one
 * row per semitone, and each instrument gets its own colour.
 */
export function drawPianoRoll(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
): void {
  const midi = project.midi;
  if (!midi) return;
  const style = project.style;
  const muted = midi.muted ?? [];
  const notes = midi.notes.filter((n) => !muted.includes(n.channel));
  if (!notes.length) return;

  const s = baseScale(style);
  const box = pianoRollBox(project);
  const opacity = Math.max(0.15, Math.min(1, style.midiRollOpacity ?? 1));
  const seconds = Math.max(2, Math.min(30, style.midiRollSeconds ?? 8));
  const headX = box.x + box.w * 0.18;
  const pxPerSec = (box.x + box.w - headX) / seconds;

  let lo = 127;
  let hi = 0;
  for (const n of notes) {
    if (n.pitch < lo) lo = n.pitch;
    if (n.pitch > hi) hi = n.pitch;
  }
  lo -= 2;
  hi += 2;
  if (hi - lo < 12) {
    const middle = (hi + lo) / 2;
    lo = Math.round(middle - 6);
    hi = Math.round(middle + 6);
  }
  const span = Math.max(1, hi - lo);
  const rowH = box.h / span;
  const noteY = (pitch: number): number => box.y + (hi - pitch) * rowH;

  ctx.save();
  ctx.globalAlpha = opacity;

  // Panel, with the same soft shadow as the channel card.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 6 * s;
  roundRect(ctx, box.x, box.y, box.w, box.h, 10 * s);
  ctx.fillStyle = '#0c0a10';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, box.x, box.y, box.w, box.h, 10 * s);
  ctx.clip();

  // A darker band on every black key row, like a real piano roll.
  for (let pitch = lo; pitch <= hi; pitch++) {
    if (!BLACK.has(((pitch % 12) + 12) % 12)) continue;
    ctx.fillStyle = 'rgba(255,255,255,0.045)';
    ctx.fillRect(box.x, noteY(pitch), box.w, rowH);
  }
  // Beat lines, so the roll reads as music and not just bars.
  const bpm = midi.bpm || 120;
  const beat = 60 / Math.max(20, bpm);
  const from = time - (headX - box.x) / pxPerSec;
  const to = time + seconds;
  const first = Math.ceil(from / beat) * beat;
  for (let t = first; t <= to; t += beat) {
    const x = headX + (t - time) * pxPerSec;
    if (x < box.x || x > box.x + box.w) continue;
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = Math.max(1, 1 * s);
    ctx.beginPath();
    ctx.moveTo(x, box.y);
    ctx.lineTo(x, box.y + box.h);
    ctx.stroke();
  }

  const noteH = Math.max(2, rowH * 0.82);
  for (const note of notes) {
    const startX = headX + (note.start - time) * pxPerSec;
    const endX = headX + (note.end - time) * pxPerSec;
    if (endX < box.x || startX > box.x + box.w) continue;
    const x0 = Math.max(box.x, startX);
    const x1 = Math.min(box.x + box.w, endX);
    if (x1 - x0 < 1.5) continue;
    const y = noteY(note.pitch) + (rowH - noteH) / 2;
    roundRect(ctx, x0, y, x1 - x0, noteH, noteH / 2);
    ctx.fillStyle = channelColour(note.channel);
    ctx.fill();
    if (note.start <= time && note.end > time) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, 1.4 * s);
      ctx.stroke();
    }
  }

  // Playhead, drawn last so the notes pass under it.
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = Math.max(1.5, 2 * s);
  ctx.beginPath();
  ctx.moveTo(headX, box.y);
  ctx.lineTo(headX, box.y + box.h);
  ctx.stroke();

  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = Math.max(1, 1.2 * s);
  roundRect(ctx, box.x, box.y, box.w, box.h, 10 * s);
  ctx.stroke();
  ctx.restore();
}

/* --------------------------------------------------------- note highway */

export interface GuideRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The pitch guide band, in project pixels, with automatic card avoidance. */
export function noteGuideRect(project: Project): GuideRect {
  const style = project.style;
  const view = midiViewOf(style);
  const card =
    view === 'channels' ? midiVisualizerBox(project) : view === 'pianoRoll' ? pianoRollBox(project) : null;
  let x = style.guideX ?? Math.round(style.width * 0.04);
  const y = style.guideY ?? Math.round(style.height * 0.04);
  const w = style.guideW ?? Math.round(style.width * 0.92);
  const h = style.guideH ?? Math.round(style.height * 0.16);
  // Keep the band clear of the card unless the user placed it there on purpose.
  if (card && x < card.x + card.w + 12 && y < card.y + card.h && y + h > card.y) {
    const shifted = card.x + card.w + 24;
    if (shifted + 200 < style.width) x = shifted;
  }
  return { x, y, w, h };
}

/**
 * Scrolling note guide for the vocal channel, in the style of a karaoke
 * "with guide" video: one row per pitch, pill notes travelling right to left
 * past a fixed playhead. The sung note turns warm while it passes the line.
 */
export function drawNoteHighway(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
): void {
  const midi = project.midi;
  if (!midi) return;
  const style = project.style;
  const s = baseScale(style);
  const muted = midi.muted ?? [];
  const notes = midi.notes.filter((n) => n.channel === midi.channel && !muted.includes(n.channel));
  if (!notes.length) return;

  const rect = noteGuideRect(project);
  const left = rect.x;
  const right = rect.x + Math.max(40, rect.w);
  const top = rect.y;
  const bandH = Math.max(40, rect.h);
  const bandW = right - left;
  const rowH = Math.max(3, bandH / 24);
  const playheadX = left + bandW * 0.28;
  const speed = bandW / 5.5; // seconds of music visible ahead of the line
  const noteColor = style.guideColor || '#ff3caa';
  const litColor = style.guideActiveColor || '#ffd23c';

  let minPitch = 127;
  let maxPitch = 0;
  for (const n of notes) {
    if (n.pitch < minPitch) minPitch = n.pitch;
    if (n.pitch > maxPitch) maxPitch = n.pitch;
  }
  minPitch -= 2;
  maxPitch += 2;
  const span = Math.max(1, maxPitch - minPitch);
  const rowY = (pitch: number): number => top + ((maxPitch - pitch) / span) * (bandH - rowH);

  ctx.save();
  ctx.globalAlpha = Math.max(0.15, Math.min(1, style.guideOpacity ?? 1));

  // White guide lines on every pitch row, with a dark edge so they stay
  // readable over a bright background.
  for (let pitch = minPitch; pitch <= maxPitch; pitch++) {
    const y = rowY(pitch) + rowH / 2;
    ctx.strokeStyle = 'rgba(20,20,20,0.75)';
    ctx.lineWidth = Math.max(1, 2 * s);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(0.6, 1.2 * s);
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  const noteH = Math.max(3, rowH * 0.7);
  for (const note of notes) {
    const startX = playheadX + (note.start - time) * speed;
    const endX = playheadX + (note.end - time) * speed;
    if (endX < left - 4 || startX > right + 4) continue;
    const x0 = Math.max(left, startX);
    const x1 = Math.min(right, endX);
    if (x1 - x0 < 2) continue;
    const y = rowY(note.pitch);
    const current = startX <= playheadX && endX >= playheadX;
    roundRect(ctx, x0, y, x1 - x0, noteH, noteH / 2);
    ctx.fillStyle = current ? litColor : noteColor;
    ctx.fill();
    ctx.strokeStyle = 'rgba(30,10,20,0.9)';
    ctx.lineWidth = Math.max(1, 1.5 * s);
    ctx.stroke();
  }

  // Playhead line, drawn last so the notes pass under it.
  const lineW = Math.max(2, 3 * s);
  ctx.strokeStyle = 'rgba(10,10,10,0.9)';
  ctx.lineWidth = lineW + 2 * s;
  ctx.beginPath();
  ctx.moveTo(playheadX, top - 6 * s);
  ctx.lineTo(playheadX, top + bandH + 6 * s);
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = lineW;
  ctx.beginPath();
  ctx.moveTo(playheadX, top - 6 * s);
  ctx.lineTo(playheadX, top + bandH + 6 * s);
  ctx.stroke();

  ctx.restore();
}
