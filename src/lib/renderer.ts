import { drawNoteHighway, drawPianoRoll } from './midiOverlays';
import { drawSongInfo } from './songInfo';
import {
  midiViewOf,
  resolveRowStyle,
  rowOf,
  type Align,
  type BackgroundMedia,
  type FillMode,
  type Line,
  type LyricRow,
  type Project,
  type Style,
} from '../types';

interface CharBox {
  ch: string;
  w: number;
  /** Advance to the next glyph: glyph width plus tracking. */
  adv: number;
  start: number;
  end: number;
}

let checker: HTMLCanvasElement | null = null;

function checkerPattern(): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!checker) {
    const size = 16;
    const c = document.createElement('canvas');
    c.width = size * 2;
    c.height = size * 2;
    const g = c.getContext('2d')!;
    g.fillStyle = '#3a3a3a';
    g.fillRect(0, 0, size * 2, size * 2);
    g.fillStyle = '#454545';
    g.fillRect(0, 0, size, size);
    g.fillRect(size, size, size, size);
    checker = c;
  }
  const tmp = document.createElement('canvas').getContext('2d');
  return tmp ? tmp.createPattern(checker, 'repeat') : null;
}

function drawCover(ctx: CanvasRenderingContext2D, el: HTMLImageElement | HTMLVideoElement, w: number, h: number): void {
  const isVideo = el instanceof HTMLVideoElement;
  const iw = isVideo ? (el as HTMLVideoElement).videoWidth : (el as HTMLImageElement).naturalWidth;
  const ih = isVideo ? (el as HTMLVideoElement).videoHeight : (el as HTMLImageElement).naturalHeight;
  if (!iw || !ih) return;
  const scale = Math.max(w / iw, h / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(el, (w - dw) / 2, (h - dh) / 2, dw, dh);
}

export function backgroundReady(bg: BackgroundMedia): boolean {
  if (bg.kind === 'image') return !!bg.image && bg.image.complete && bg.image.naturalWidth > 0;
  if (bg.kind === 'video') return !!bg.video && bg.video.readyState >= 2;
  return false;
}

/* ------------------------------------------------------------- text layout */

function fontString(style: Style, size: number): string {
  return `${style.fontWeight} ${size}px "${style.fontFamily}", "Segoe UI", Arial, sans-serif`;
}

function layoutChars(
  ctx: CanvasRenderingContext2D,
  line: Line,
  style: Style,
  fontSize: number,
  tracking: number,
): { chars: CharBox[]; total: number } {
  ctx.font = fontString(style, fontSize);
  const chars: CharBox[] = [];
  const spaceW = ctx.measureText(' ').width;
  const push = (ch: string, w: number, start: number, end: number) =>
    chars.push({ ch, w, adv: w + tracking, start, end });

  if (line.words.length > 1) {
    line.words.forEach((word, wi) => {
      const start = Number.isFinite(word.start) ? word.start : line.start;
      const end = Math.max(start + 0.02, Number.isFinite(word.end) ? word.end : start + 0.3);
      const glyphs = Array.from(word.text);
      const step = (end - start) / Math.max(1, glyphs.length);
      glyphs.forEach((ch, gi) => {
        push(ch, ctx.measureText(ch).width, start + step * gi, start + step * (gi + 1));
      });
      if (wi < line.words.length - 1) push(' ', spaceW, end, end);
    });
  } else {
    const glyphs = Array.from(line.text);
    const dur = Math.max(0.05, line.end - line.start);
    const step = dur / Math.max(1, glyphs.length);
    glyphs.forEach((ch, i) => {
      push(
        ch,
        ch === ' ' ? spaceW : ctx.measureText(ch).width,
        line.start + step * i,
        line.start + step * (i + 1),
      );
    });
  }
  // The last glyph has no trailing gap, so its tracking must not widen the line.
  const total = chars.length ? Math.max(0, chars.reduce((sum, c) => sum + c.adv, 0) - tracking) : 0;
  return { chars, total };
}

/** Fill paint for one text layer: solid colour, or a gradient across the line. */
function textPaint(
  ctx: CanvasRenderingContext2D,
  style: Style,
  from: string,
  to: string,
  mode: FillMode,
  x: number,
  y: number,
  w: number,
  h: number,
): string | CanvasGradient {
  if (mode === 'solid') return from;
  const cx = x + w / 2;
  if (mode === 'radial') {
    const radius = Math.max(1, Math.max(w, h) / 2);
    const g = ctx.createRadialGradient(cx, y, 0, cx, y, radius);
    g.addColorStop(0, from);
    g.addColorStop(1, to);
    return g;
  }
  const angle = ((style.gradientAngle || 0) * Math.PI) / 180;
  const half = (Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h) / 2 || 1;
  const dx = Math.cos(angle) * half;
  const dy = Math.sin(angle) * half;
  const g = ctx.createLinearGradient(cx - dx, y - dy, cx + dx, y + dy);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
}

function paint(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fill: string | CanvasGradient,
  style: Style,
  shadow: boolean,
): void {
  if (shadow && style.shadowEnabled) {
    ctx.shadowColor = style.shadowColor;
    ctx.shadowBlur = style.shadowBlur;
    ctx.shadowOffsetX = style.shadowOffsetX;
    ctx.shadowOffsetY = style.shadowOffsetY;
  } else {
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  if (style.strokeEnabled && style.strokeWidth > 0) {
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = style.strokeWidth * 2;
    ctx.strokeStyle = style.strokeColor;
    ctx.strokeText(text, x, y);
  }
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  line: Line,
  time: number,
  style: Style,
  opts: {
    alpha: number;
    scale: number;
    y: number;
    karaoke: boolean;
    align: Align;
    x: number;
    /** Time the line starts to appear (default: its start). */
    appear?: number;
    /** Time the line is gone (default: its end). */
    leave?: number;
  },
): void {
  const text = line.text;
  if (!text.trim()) return;

  // Each row may hug a different edge, so only the room on its own side counts.
  const margin = style.width * 0.03;
  const maxW =
    opts.align === 'left'
      ? style.width - opts.x - margin
      : opts.align === 'right'
        ? opts.x - margin
        : Math.min(opts.x, style.width - opts.x) * 2 - margin * 2;
  // Tracking is set in px at the base font size, so it shrinks with the line.
  const trackingAt = (size: number) => (style.tracking || 0) * (size / Math.max(1, style.fontSize));
  let fontSize = style.fontSize * opts.scale;
  let layout = layoutChars(ctx, line, style, fontSize, trackingAt(fontSize));
  if (layout.total > maxW && layout.total > 0) {
    fontSize = Math.max(8, fontSize * ((maxW / layout.total) * 0.99));
    layout = layoutChars(ctx, line, style, fontSize, trackingAt(fontSize));
  }
  if (!layout.chars.length) return;

  const { chars, total } = layout;
  const track = trackingAt(fontSize);
  const anchor = opts.x;
  const x0 = opts.align === 'left' ? anchor : opts.align === 'right' ? anchor - total : anchor - total / 2;

  // Fade / Roll / Zoom: the fade times also drive the movement.
  const anim = style.transition ?? 'fade';
  const fading = style.fadeEnabled !== false && anim !== 'none';
  const fadeIn = fading ? style.fadeIn / 1000 : 0;
  const fadeOut = fading ? style.fadeOut / 1000 : 0;
  const appear = opts.appear ?? line.start;
  const leave = opts.leave ?? line.end;
  let alpha = opts.alpha;
  let moveY = 0;
  let animScale = 1;
  if (opts.karaoke) {
    const pIn = fadeIn > 0 ? Math.max(0, Math.min(1, (time - appear) / fadeIn)) : 1;
    // Fade out only in the room after the last word: a line that leaves right
    // when it ends keeps its full colour until the wipe has reached the end.
    const outFrom = leave - fadeOut;
    const pOut =
      fadeOut > 0 && outFrom >= line.end - 0.001
        ? Math.max(0, Math.min(1, (leave - time) / fadeOut))
        : 1;
    alpha *= pIn * pOut;
    if (anim === 'roll') moveY = (1 - pIn) * fontSize * 0.55 - (1 - pOut) * fontSize * 0.55;
    else if (anim === 'zoom') animScale = 0.84 + 0.16 * Math.min(pIn, pOut);
  }
  alpha = Math.max(0, Math.min(1, alpha));
  if (alpha <= 0.004) return;

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = fontString(style, fontSize);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  const baseY = opts.y + moveY;
  if (animScale !== 1) {
    const cx = x0 + total / 2;
    ctx.translate(cx, baseY);
    ctx.scale(animScale, animScale);
    ctx.translate(-cx, -baseY);
  }

  // Gradients are created here so they share the text's coordinate space.
  const baseFill = textPaint(ctx, style, style.baseColor, style.baseColor2, style.baseFill, x0, baseY, total, fontSize);
  const litFill = textPaint(
    ctx,
    style,
    style.highlightColor,
    style.highlightColor2,
    style.highlightFill,
    x0,
    baseY,
    total,
    fontSize,
  );

  if (track === 0) {
    paint(ctx, text, x0, baseY, baseFill, style, true);
  } else {
    let gx = x0;
    for (const c of chars) {
      paint(ctx, c.ch, gx, baseY, baseFill, style, true);
      gx += c.adv;
    }
  }

  // Karaoke sweep
  if (opts.karaoke && style.karaokeMode !== 'none' && time >= line.start) {
    let sweep = 0;
    for (const c of chars) {
      if (time >= c.end) {
        sweep += c.adv;
        continue;
      }
      if (time > c.start) {
        const p = style.karaokeMode === 'word' ? 0 : (time - c.start) / Math.max(0.001, c.end - c.start);
        sweep += c.adv * Math.min(1, Math.max(0, p));
      }
      break;
    }
    if (sweep > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0 - 4, baseY - fontSize, sweep + 4, fontSize * 2);
      ctx.clip();
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      if (track === 0) {
        paint(ctx, text, x0, baseY, litFill, style, false);
      } else {
        let gx = x0;
        for (const c of chars) {
          paint(ctx, c.ch, gx, baseY, litFill, style, false);
          gx += c.adv;
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export interface DrawOptions {
  checker?: boolean;
  /** Used by the exporter to render pure background instead of transparency. */
  solid?: boolean;
  /** True in the preview: the channel card is an editing aid, not part of the video. */
  interactive?: boolean;
  /** Draw at another resolution: the canvas is style pixels times this factor. */
  scale?: number;
}

export function drawFrame(
  ctx: CanvasRenderingContext2D,
  project: Project,
  bg: BackgroundMedia,
  time: number,
  opts: DrawOptions = {},
): void {
  const style = project.style;
  const { width, height } = style;
  // Delay Time: the lyrics run `delay` ms behind the audio.
  const t = time - (style.delay || 0) / 1000;
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
  ctx.save();
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.clearRect(0, 0, width, height);

  if (backgroundReady(bg) && bg.kind === 'image' && bg.image) {
    drawCover(ctx, bg.image, width, height);
  } else if (backgroundReady(bg) && bg.kind === 'video' && bg.video) {
    drawCover(ctx, bg.video, width, height);
  } else if (opts.checker) {
    const pat = checkerPattern();
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, width, height);
    } else {
      ctx.fillStyle = '#3a3a3a';
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    ctx.fillStyle = style.bgColor || '#000000';
    ctx.fillRect(0, 0, width, height);
  }

  if (style.bgDim > 0) {
    ctx.fillStyle = `rgba(0,0,0,${Math.min(1, Math.max(0, style.bgDim))})`;
    ctx.fillRect(0, 0, width, height);
  }

  // Two rows: each one can hold its own line, so a second vocal that starts
  // before the previous line ends stays on screen instead of replacing it.
  const rowLayout = (row: LyricRow): { align: Align; x: number; y: number } => {
    const own = style.rows?.[row];
    return {
      align: own?.align ?? style.align,
      x: own?.x ?? style.posX,
      y: own?.y ?? style.posY + row * style.fontSize * style.lineGap,
    };
  };
  const leadIn = Math.max(0, style.lineLeadIn || 0);
  const hold = Math.max(0, style.holdTime || 0);
  /**
   * The line a row shows now. It appears `lineLeadIn` seconds early (so the
   * singer reads it before the wipe), stays `holdTime` after its last word,
   * and gives the row up when the next line on that row is ready.
   */
  const shown = (row: LyricRow): { line: Line; appear: number; leave: number } | null => {
    const list = project.lines.filter((l) => rowOf(l) === row).sort((a, b) => a.start - b.start);
    // Windows never overlap: a line cannot appear before the one in front of
    // it has finished, so the row never jumps to the next line and back.
    let best: { line: Line; appear: number; leave: number } | null = null;
    for (let i = 0; i < list.length; i++) {
      const line = list[i];
      const prevEnd = i > 0 ? list[i - 1].end : Number.NEGATIVE_INFINITY;
      const next = list[i + 1];
      // The next line waits for this one to end before its own early show.
      const nextAppear = next ? Math.max(next.start - leadIn, line.end) : Number.POSITIVE_INFINITY;
      const appear = Math.max(line.start - leadIn, prevEnd);
      const leave = Math.max(line.start + 0.1, Math.min(line.end + hold, nextAppear));
      if (t < appear || t > leave) continue;
      // A later window starts where this one ends, so the later line wins there.
      best = { line, appear, leave };
    }
    return best;
  };
  // Soonest line on a row that starts at/after `from` (array order is not time order).
  const nextIn = (row: number, from: number): Line | undefined => {
    let best: Line | undefined;
    for (const l of project.lines) {
      if (rowOf(l) !== row || l.start < from - 0.001) continue;
      if (!best || l.start < best.start) best = l;
    }
    return best;
  };
  const dim = (line: Line, row: LyricRow) => {
    const place = rowLayout(row);
    drawLine(ctx, line, t, resolveRowStyle(style, row), {
      alpha: style.nextOpacity,
      scale: style.nextScale,
      y: place.y,
      karaoke: false,
      align: place.align,
      x: place.x,
    });
  };
  // A row can hold only one line: the line whose turn it is wins over a
  // preview, and a preview is never painted twice on the same baseline.
  for (const row of [0, 1] as const) {
    const entry = shown(row);
    if (entry) {
      const place = rowLayout(row);
      drawLine(ctx, entry.line, t, resolveRowStyle(style, row), {
        alpha: 1,
        scale: 1,
        y: place.y,
        karaoke: true,
        align: place.align,
        x: place.x,
        appear: entry.appear,
        leave: entry.leave,
      });
      continue;
    }
    if (!style.showNext) continue;
    const upcoming = nextIn(row, t);
    if (!upcoming) continue;
    // At the start of the song the row stays empty: no dim preview before the
    // first line, it only shows when its lead-in starts. The preview is for the
    // gap between two lines on the same row.
    const hasEarlier = project.lines.some(
      (l) => l !== upcoming && rowOf(l) === row && l.end <= upcoming.start,
    );
    if (hasEarlier) dim(upcoming, row);
  }

  // MIDI overlays sit above the background and below nothing else, so the same
  // drawing runs in the preview, the PNG export and the video render.
  if (project.midi) {
    // The falling piano roll and the pitch guide follow their own switch.
    const view = midiViewOf(style);
    if (view === 'pianoRoll') drawPianoRoll(ctx, project, t);
    if (style.showNoteHighway) drawNoteHighway(ctx, project, t);
  }

  // Song info card and structure tag sit on top of everything else.
  drawSongInfo(ctx, project, t);

  ctx.restore();
}

