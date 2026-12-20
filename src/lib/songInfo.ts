import type { SongInfo } from '../types';

/** Tag images for the song structure, copied from Pictures/tagsongv2 into public/tags. */
export interface StructureTagDef {
  key: string;
  label: string;
}

export const STRUCTURE_TAGS: StructureTagDef[] = [
  { key: 'intro', label: 'Intro' },
  { key: 'verse', label: 'Verse' },
  { key: 'prechorus', label: 'Pre-Chorus' },
  { key: 'chorus', label: 'Chorus' },
  { key: 'postchorus', label: 'Post-Chorus' },
  { key: 'hook', label: 'Hook' },
  { key: 'refrain', label: 'Refrain' },
  { key: 'bridge', label: 'Bridge' },
  { key: 'instrumental', label: 'Instrumental' },
  { key: 'outro', label: 'Outro' },
];

export function tagLabel(key: string): string {
  return STRUCTURE_TAGS.find((t) => t.key === key)?.label ?? key;
}

/** Relative to index.html so it works both in vite dev and inside Electron (file://). */
export function tagUrl(key: string): string {
  return `./tags/${key}.png`;
}

/** A fresh song info block; the project title fills the title when it is real. */
export function makeSongInfo(title = ''): SongInfo {
  return {
    enabled: true,
    title: title === 'Untitled' ? '' : title,
    artist: '',
    producer: '',
    language: '',
    cover: '',
    from: 0,
    to: 5,
    parts: [],
  };
}

/** The Structure line on the card: the parts in time order, each label once. */
export function structureSummary(info: SongInfo): string {
  const parts = [...info.parts].sort((a, b) => a.start - b.start);
  const seen = new Set<string>();
  const labels: string[] = [];
  for (const part of parts) {
    const label = tagLabel(part.tag);
    if (!seen.has(label)) {
      seen.add(label);
      labels.push(label);
    }
  }
  return labels.length ? labels.join(', ') : 'Not yet determined';
}

/* ------------------------------------------------------------- images */

const images = new Map<string, HTMLImageElement>();

/** Return the image only when it is decoded; otherwise start loading it. */
function getImage(url: string): HTMLImageElement | null {
  let img = images.get(url);
  if (!img) {
    img = new Image();
    img.src = url;
    images.set(url, img);
  }
  return img.complete && img.naturalWidth > 0 && img.naturalHeight > 0 ? img : null;
}

/** Decoded tag image, or null while it still loads. */
export function tagImage(key: string): HTMLImageElement | null {
  return getImage(tagUrl(key));
}

/** Wait until the cover and every structure tag of the song info are decoded. */
export function preloadSongInfo(info: SongInfo | undefined): Promise<void> {
  if (!info) return Promise.resolve();
  const urls = new Set<string>();
  if (info.cover) urls.add(info.cover);
  for (const part of info.parts) urls.add(tagUrl(part.tag));
  const jobs = [...urls].map((url) => {
    if (getImage(url)) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const img = images.get(url)!;
      const done = () => resolve();
      img.addEventListener('load', done, { once: true });
      img.addEventListener('error', done, { once: true });
    });
  });
  return Promise.all(jobs).then(() => undefined);
}

/* ------------------------------------------------------------- drawing */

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

const FAMILY = '"Segoe UI", Arial, sans-serif';

/** Set the font, shrinking the size when the text is wider than maxW. */
function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: number,
  size: number,
  maxW: number,
): void {
  let fs = size;
  ctx.font = `${weight} ${fs}px ${FAMILY}`;
  const w = text ? ctx.measureText(text).width : 0;
  if (w > maxW && w > 0) {
    fs = Math.max(8, fs * (maxW / w));
    ctx.font = `${weight} ${fs}px ${FAMILY}`;
  }
}

function drawCard(
  ctx: CanvasRenderingContext2D,
  project: { style: { width: number; height: number } },
  info: SongInfo,
  alpha: number,
  s: number,
): void {
  const W = project.style.width;
  const H = project.style.height;
  const x = Math.round(W * 0.055);
  const y = Math.round(H * 0.075);
  const w = Math.round(W * 0.89);
  const h = Math.round(H * 0.35);
  const r = 28 * s;

  ctx.save();
  ctx.globalAlpha = alpha;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 22 * s;
  ctx.shadowOffsetY = 8 * s;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = 'rgba(84, 113, 97, 0.97)';
  ctx.fill();
  ctx.restore();

  roundRect(ctx, x, y, w, h, r);
  ctx.strokeStyle = 'rgba(24, 40, 32, 0.9)';
  ctx.lineWidth = 8 * s;
  ctx.stroke();
  roundRect(ctx, x + 7 * s, y + 7 * s, w - 14 * s, h - 14 * s, Math.max(2, r - 6 * s));
  ctx.strokeStyle = 'rgba(214, 228, 214, 0.85)';
  ctx.lineWidth = 3 * s;
  ctx.stroke();

  // Cover art on the left.
  const pad = 22 * s;
  const coverSize = h - pad * 2;
  const cx = x + pad;
  const cy = y + pad;
  const cover = info.cover ? getImage(info.cover) : null;
  ctx.save();
  roundRect(ctx, cx, cy, coverSize, coverSize, 4 * s);
  ctx.clip();
  ctx.fillStyle = 'rgba(30, 42, 34, 0.75)';
  ctx.fillRect(cx, cy, coverSize, coverSize);
  if (cover) {
    const scale = Math.max(coverSize / cover.naturalWidth, coverSize / cover.naturalHeight);
    const dw = cover.naturalWidth * scale;
    const dh = cover.naturalHeight * scale;
    ctx.drawImage(cover, cx + (coverSize - dw) / 2, cy + (coverSize - dh) / 2, dw, dh);
  }
  ctx.restore();

  // Thin divider between the cover and the text, like the reference card.
  const divX = cx + coverSize + 26 * s;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(divX, y + pad);
  ctx.lineTo(divX, y + h - pad);
  ctx.stroke();

  const tx = divX + 28 * s;
  const maxW = x + w - pad - tx;

  ctx.fillStyle = '#f5f8f4';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 4 * s;
  ctx.shadowOffsetY = 2 * s;

  // Title.
  const title = info.title.trim();
  if (title) {
    fitText(ctx, title, 700, 50 * s, maxW);
    ctx.fillText(title, tx, y + pad + 58 * s);
  }

  // Artist on the left, producer on the right of the same row.
  const artist = info.artist.trim();
  const producer = info.producer.trim() ? `Producer: ${info.producer.trim()}` : '';
  const row2Y = y + pad + 154 * s;
  if (artist) {
    fitText(ctx, artist, 600, 34 * s, producer ? maxW * 0.46 : maxW);
    ctx.fillText(artist, tx, row2Y);
  }
  if (producer) {
    fitText(ctx, producer, 600, 32 * s, maxW * 0.48);
    ctx.fillText(producer, tx + maxW * 0.52, row2Y);
  }

  // Language.
  const language = info.language.trim();
  if (language) {
    const text = `Language: ${language}`;
    fitText(ctx, text, 600, 34 * s, maxW);
    ctx.fillText(text, tx, y + pad + 224 * s);
  }

  // Structure, built from the parts on the structure track.
  const structure = `Structure: ${structureSummary(info)}`;
  fitText(ctx, structure, 600, 34 * s, maxW);
  ctx.fillText(structure, tx, y + pad + 294 * s);

  ctx.restore();
}

function drawStructureTag(
  ctx: CanvasRenderingContext2D,
  project: { style: { width: number; height: number } },
  info: SongInfo,
  time: number,
  s: number,
): void {
  const part = info.parts.find((p) => time >= p.start && time < p.end);
  if (!part) return;
  const img = getImage(tagUrl(part.tag));
  if (!img) return;

  const W = project.style.width;
  const H = project.style.height;
  const fade = 0.25;
  let alpha = 1;
  if (part.start > 0) alpha = Math.min(alpha, Math.max(0, (time - part.start) / fade));
  alpha = Math.min(alpha, Math.max(0, (part.end - time) / fade));
  if (alpha <= 0.004) return;

  const tagH = Math.round(H * 0.17);
  const tagW = Math.round(tagH * (img.naturalWidth / img.naturalHeight));
  const x = Math.round(W * 0.04);
  const y = Math.round(H - tagH - H * 0.04);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 12 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.drawImage(img, x, y, tagW, tagH);
  ctx.restore();
}

/**
 * Song info card at the start of the video and the structure tag at the
 * bottom-left corner. Drawn on top of the picture, the lyrics and the MIDI
 * overlays, so the same code runs in the preview and in every export.
 */
export function drawSongInfo(
  ctx: CanvasRenderingContext2D,
  project: { style: { width: number; height: number }; songInfo?: SongInfo },
  time: number,
): void {
  const info = project.songInfo;
  if (!info || !info.enabled) return;
  const s = Math.max(0.4, project.style.width / 1920);

  const from = info.from ?? 0;
  const to = info.to ?? from + 5;
  if (time >= from && time <= to) {
    const fade = 0.35;
    let alpha = 1;
    if (from > 0) alpha = Math.min(alpha, Math.max(0, (time - from) / fade));
    alpha = Math.min(alpha, Math.max(0, (to - time) / fade));
    if (alpha > 0.004) drawCard(ctx, project, info, alpha, s);
  }

  drawStructureTag(ctx, project, info, time, s);
}
