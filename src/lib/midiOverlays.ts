import type { Project } from '../types';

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
  rows: VisualizerRow[];
}

/**
 * Where the channel card sits, in project pixels. The card follows the canvas
 * size, so a 720p and a 4K project look the same.
 */
export function midiVisualizerBox(project: Project): VisualizerBox {
  const style = project.style;
  const s = Math.max(0.4, style.width / 1920);
  const margin = 24 * s;
  const pad = 14 * s;
  const headH = 44 * s;
  const rowH = 38 * s;
  const gap = 9 * s;
  const w = 520 * s;
  const channels = [...(project.midi?.channels ?? [])].sort((a, b) => a.channel - b.channel);
  const rows: VisualizerRow[] = channels.map((c, i) => ({
    channel: c.channel,
    y: margin + headH + pad + i * (rowH + gap),
  }));
  const bodyH = pad * 2 + Math.max(1, channels.length) * (rowH + gap);
  const h = headH + bodyH + 30 * s;
  return { x: margin, y: margin, w, h, headH, rowH, pad, rows };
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

/** Channel card: one row per MIDI channel with an activity bar and its name. */
export function drawMidiVisualizer(
  ctx: CanvasRenderingContext2D,
  project: Project,
  time: number,
): void {
  const midi = project.midi;
  if (!midi) return;
  const style = project.style;
  const s = Math.max(0.4, style.width / 1920);
  const box = midiVisualizerBox(project);
  const { x, y, w, h, headH, rowH, pad } = box;
  const font = (size: number, weight = 600) =>
    `${weight} ${Math.round(size * s)}px "Segoe UI", Arial, sans-serif`;
  const muted = midi.muted ?? [];

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 18 * s;
  ctx.shadowOffsetY = 6 * s;
  roundRect(ctx, x, y, w, h, 10 * s);
  ctx.fillStyle = '#2a0a0c';
  ctx.fill();
  ctx.restore();

  // Title bar, like the mixer window of the reference app.
  ctx.save();
  roundRect(ctx, x, y, w, headH, 10 * s);
  ctx.clip();
  ctx.fillStyle = '#8b0d13';
  ctx.fillRect(x, y, w, headH);
  ctx.restore();
  ctx.fillStyle = '#ffffff';
  ctx.font = font(20, 700);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('MIDI Visualizer', x + pad, y + headH / 2);
  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = font(13, 500);
  ctx.textAlign = 'right';
  ctx.fillText('Channels', x + w - pad, y + headH / 2);

  for (const row of box.rows) {
    const channel = midi.channels.find((c) => c.channel === row.channel);
    if (!channel) continue;
    const isMuted = muted.includes(channel.channel);
    // How many notes of this channel sound right now: this drives the bar.
    let active = 0;
    for (const note of midi.notes) {
      if (note.channel === channel.channel && note.start <= time && note.end > time) active++;
    }
    const barH = Math.min(rowH * 0.68, (12 + Math.min(4, active) * 8) * s);

    ctx.save();
    roundRect(ctx, x + pad, row.y, w - pad * 2, rowH, 6 * s);
    ctx.fillStyle = isMuted ? '#2f2f2f' : '#000000';
    ctx.fill();
    ctx.strokeStyle = isMuted ? '#4a4a4a' : '#6b1a1f';
    ctx.lineWidth = 1.5 * s;
    ctx.stroke();
    ctx.restore();

    // Activity bar on the left edge of the row.
    const barX = x + pad + 6 * s;
    ctx.fillStyle = isMuted || active === 0 ? '#4a4a4a' : '#34d6c4';
    ctx.fillRect(barX, row.y + rowH - 3 * s - barH, 5 * s, barH);

    ctx.fillStyle = isMuted ? '#8a8a8a' : '#ffffff';
    ctx.font = font(13, 600);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(channel.channel + 1), barX + 12 * s, row.y + rowH / 2);

    ctx.fillStyle = isMuted ? '#8a8a8a' : '#f2e9ea';
    ctx.font = font(15, 500);
    ctx.textAlign = 'right';
    ctx.fillText(
      isMuted ? `${channel.name} — muted` : channel.name,
      x + w - pad - 10 * s,
      row.y + rowH / 2,
    );
  }

  const bpm = midi.bpm || 120;
  const beats = midi.beatsPerBar || 4;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.font = font(14, 500);
  ctx.textAlign = 'center';
  ctx.fillText(`${bpm}BPM · ${beats}/4 · Speed: 100%`, x + w / 2, y + h - 18 * s);

  if (!box.rows.length) {
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = font(14, 500);
    ctx.textAlign = 'left';
    ctx.fillText('No MIDI channels', x + pad, y + headH + pad + 16 * s);
  }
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

/* --------------------------------------------------------- note highway */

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
  const s = Math.max(0.4, style.width / 1920);
  const muted = midi.muted ?? [];
  const notes = midi.notes.filter((n) => n.channel === midi.channel && !muted.includes(n.channel));
  if (!notes.length) return;

  const card = style.showMidiVisualizer ? midiVisualizerBox(project) : null;
  const left = Math.max(style.width * 0.04, card ? card.x + card.w + 24 * s : 0);
  const right = style.width * 0.96;
  const bandW = right - left;
  const top = style.height * 0.04;
  const bandH = style.height * 0.16;
  const rowH = Math.max(4, bandH / 24);
  const playheadX = left + bandW * 0.28;
  const speed = bandW / 5.5; // seconds of music visible ahead of the line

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

  const noteH = Math.max(4, rowH * 0.7);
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
    ctx.fillStyle = current ? '#ffd23c' : '#ff3caa';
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
