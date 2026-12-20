import { midiViewOf, type Project, type Style } from '../types';

const BLACK = new Set([1, 3, 6, 8, 10]);
const NOTE_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const mod12 = (p: number): number => ((p % 12) + 12) % 12;
const baseScale = (style: Style): number => Math.max(0.4, style.width / 1920);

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

/* ------------------------------------------------------------ piano roll */

/** Frame of the piano roll, in project pixels. */
export function pianoRollBox(project: Project): GuideRect {
  const style = project.style;
  const x = style.midiRollX ?? Math.round(style.width * 0.05);
  const y = style.midiRollY ?? Math.round(style.height * 0.03);
  const w = style.midiRollW ?? Math.round(style.width * 0.9);
  const h = style.midiRollH ?? Math.round(style.height * 0.5);
  return { x, y, w: Math.max(160, w), h: Math.max(80, h) };
}

/** One fixed colour per MIDI channel, so an instrument keeps its colour. */
export function channelColour(channel: number, light = 58, sat = 80): string {
  const hue = (channel * 47 + 8) % 360;
  return `hsl(${hue}, ${sat}%, ${light}%)`;
}

/**
 * Falling piano roll of every unmuted channel, in the style of a piano video:
 * the keyboard sits along the bottom, notes fall toward it from above, each
 * instrument keeps its own colour, and the keys light up while a note sounds.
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
  const seconds = Math.max(2, Math.min(30, style.midiRollSeconds ?? 4));

  // Keyboard along the bottom, falling zone above it.
  const kbH = Math.max(16 * s, Math.min(box.h * 0.24, 150 * s));
  const kbTop = box.y + box.h - kbH;
  const fallTop = box.y;
  const fallH = Math.max(1, kbTop - fallTop);
  const pxPerSec = fallH / seconds;
  const yAt = (t: number): number => kbTop - (t - time) * pxPerSec;

  // Pitch range follows the notes, rounded to octaves and at least two octaves.
  let minPitch = 127;
  let maxPitch = 0;
  for (const n of notes) {
    if (n.pitch < minPitch) minPitch = n.pitch;
    if (n.pitch > maxPitch) maxPitch = n.pitch;
  }
  let lo = Math.max(0, Math.floor((minPitch - 2) / 12) * 12);
  let hi = Math.min(127, Math.floor((maxPitch + 2) / 12) * 12 + 11);
  while (hi - lo < 23) {
    if (hi < 127) hi = Math.min(127, hi + 12);
    else lo = Math.max(0, lo - 12);
  }

  const whites: number[] = [];
  for (let p = lo; p <= hi; p++) if (!BLACK.has(mod12(p))) whites.push(p);
  const kw = box.w / Math.max(1, whites.length);
  const whiteBefore = (p: number): number => {
    let n = 0;
    for (let q = lo; q < p; q++) if (!BLACK.has(mod12(q))) n++;
    return n;
  };
  const keyCenter = (p: number): number =>
    BLACK.has(mod12(p))
      ? box.x + whiteBefore(p) * kw
      : box.x + (whiteBefore(p) + 0.5) * kw;
  const noteWidth = (p: number): number =>
    Math.max(2 * s, (BLACK.has(mod12(p)) ? kw * 0.62 : kw * 0.86));

  // Pitch that is sounding right now, with the colour of its channel.
  const active = new Map<number, string>();
  for (const note of notes) {
    if (note.start <= time && note.end > time) {
      active.set(note.pitch, channelColour(note.channel, 62, 90));
    }
  }

  ctx.save();
  ctx.globalAlpha = opacity;

  // Dark panel with the same soft shadow as the rest of the overlays.
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 6 * s;
  roundRect(ctx, box.x, box.y, box.w, box.h, 10 * s);
  ctx.fillStyle = '#050507';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, box.x, box.y, box.w, box.h, 10 * s);
  ctx.clip();

  const bpm = midi.bpm || 120;
  const beat = 60 / Math.max(20, bpm);
  const beatsPerBar = midi.beatsPerBar || 4;
  const bar = beat * beatsPerBar;

  // Vertical guides at the octave lines, so the pitch columns read clearly.
  for (let p = lo; p <= hi; p++) {
    if (mod12(p) !== 0) continue;
    const gx = box.x + whiteBefore(p) * kw;
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = Math.max(1, 1 * s);
    ctx.beginPath();
    ctx.moveTo(gx, fallTop);
    ctx.lineTo(gx, kbTop);
    ctx.stroke();
  }

  // Time grid: bars are brighter and carry their number, beats are faint.
  const endTime = time + seconds;
  for (let t = Math.ceil(time / beat - 1e-6) * beat; t <= endTime; t += beat) {
    const y = yAt(t);
    if (y < fallTop || y > kbTop) continue;
    const isBar = Math.abs(t / bar - Math.round(t / bar)) < 1e-4;
    ctx.strokeStyle = isBar ? 'rgba(255,255,255,0.18)' : 'rgba(255,255,255,0.07)';
    ctx.lineWidth = Math.max(1, (isBar ? 1.6 : 1) * s);
    ctx.beginPath();
    ctx.moveTo(box.x, y);
    ctx.lineTo(box.x + box.w, y);
    ctx.stroke();
    if (isBar) {
      const num = Math.round(t / bar) + 1;
      const fs = Math.max(8, Math.round(13 * s));
      ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(String(num), box.x + 6 * s, y - 4 * s);
    }
  }

  // Keyboard: white keys first, then the shorter black keys on top.
  ctx.fillStyle = '#0b0d10';
  ctx.fillRect(box.x, kbTop, box.w, kbH);
  const keyGap = Math.max(0.6, 1 * s);
  for (const p of whites) {
    const kx = box.x + whiteBefore(p) * kw;
    const lit = active.get(p);
    ctx.fillStyle = lit ?? '#dfe3e7';
    ctx.fillRect(kx, kbTop, Math.max(1, kw - keyGap), kbH);
    if (!lit) {
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(kx, kbTop + kbH * 0.86, Math.max(1, kw - keyGap), kbH * 0.14);
    }
  }
  const blackH = kbH * 0.62;
  const blackW = Math.max(1, kw * 0.62);
  for (let p = lo; p <= hi; p++) {
    if (!BLACK.has(mod12(p))) continue;
    const kx = keyCenter(p) - blackW / 2;
    const lit = active.get(p);
    ctx.fillStyle = lit ?? '#0a0c0f';
    ctx.fillRect(kx, kbTop, blackW, blackH);
  }
  // Bright rim on the top edge of the keyboard.
  ctx.save();
  ctx.shadowColor = 'rgba(130, 200, 255, 0.9)';
  ctx.shadowBlur = 12 * s;
  ctx.fillStyle = 'rgba(200, 230, 255, 0.85)';
  ctx.fillRect(box.x, kbTop - 1.5 * s, box.w, 2.5 * s);
  ctx.restore();

  // Notes that are sounding right now run over the keyboard, like a held key.
  for (const note of notes) {
    if (!(note.start <= time && note.end > time)) continue;
    const botY = Math.min(box.y + box.h, yAt(note.start));
    if (botY <= kbTop) continue;
    const cx = keyCenter(note.pitch);
    const nw = noteWidth(note.pitch);
    const colour = channelColour(note.channel, 62, 90);
    ctx.save();
    ctx.shadowColor = colour;
    ctx.shadowBlur = 16 * s;
    ctx.globalAlpha = opacity * 0.8;
    roundRect(ctx, cx - nw / 2, kbTop - 1, nw, botY - kbTop + 1, Math.min(nw * 0.3, 5 * s));
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.restore();
  }

  // Falling notes, clipped to the zone above the keyboard.
  ctx.save();
  ctx.beginPath();
  ctx.rect(box.x, fallTop, box.w, fallH);
  ctx.clip();
  for (const note of notes) {
    const topY = yAt(note.end);
    const botY = yAt(note.start);
    if (botY < fallTop || topY > kbTop) continue;
    const isActive = note.start <= time && note.end > time;
    const cx = keyCenter(note.pitch);
    const nw = noteWidth(note.pitch);
    const colour = channelColour(note.channel, isActive ? 68 : 58, isActive ? 90 : 80);
    const y0 = Math.max(fallTop, topY);
    const y1 = Math.min(kbTop, botY);
    const h = y1 - y0;
    if (h < 1) continue;

    ctx.save();
    ctx.shadowColor = colour;
    ctx.shadowBlur = (isActive ? 18 : 9) * s;
    roundRect(ctx, cx - nw / 2, y0, nw, h, Math.min(nw * 0.32, 6 * s));
    ctx.fillStyle = colour;
    ctx.fill();
    ctx.restore();

    // Note name near the bottom of the note, like the reference visual.
    const fs = Math.min(nw * 0.62, 13 * s);
    const name = NOTE_NAMES[mod12(note.pitch)];
    if (fs >= 7 * s && nw * 0.95 >= fs * 0.62 && h > fs * 1.3) {
      ctx.font = `700 ${Math.max(7, Math.round(fs))}px "Segoe UI", Arial, sans-serif`;
      if (ctx.measureText(name).width <= nw * 0.95) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'alphabetic';
        const ty = y1 - Math.max(3 * s, fs * 0.28);
        ctx.lineWidth = Math.max(1, 2 * s);
        ctx.strokeStyle = 'rgba(0,0,0,0.6)';
        ctx.strokeText(name, cx, ty);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(name, cx, ty);
      }
    }
  }
  ctx.restore();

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
  const card = view === 'pianoRoll' ? pianoRollBox(project) : null;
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
