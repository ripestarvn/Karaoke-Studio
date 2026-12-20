import { memo, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react';
import type { AudioEngine } from '../lib/audioEngine';
import { rowOf, type Line, type LyricRow, type Project, type StructurePart } from '../types';
import { clamp, formatTime } from '../lib/utils';
import { channelInstrument } from '../lib/midi';
import { tagImage, tagLabel } from '../lib/songInfo';

interface Props {
  project: Project;
  engine: AudioEngine;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onUpdateLine: (id: string, patch: Partial<Line>) => void;
  onSeek: (t: number) => void;
  tapMode: 'off' | 'line' | 'word';
  onTapMode: (m: 'off' | 'line' | 'word') => void;
  onTap: () => void;
  onAutoDistribute: () => void;
  onGenerateWords: () => void;
  /** Channel shown in the melody overlay when a MIDI / KAR file was imported. */
  onMidiChannel?: (channel: number) => void;
  /** Double-click on a syllable cell: edit its text. */
  onEditWord?: (lineId: string, wordIndex: number) => void;
  /** Drag or trim a structure part on the structure track. */
  onUpdateParts?: (parts: StructurePart[]) => void;
}

type DragMode = 'move' | 'resize-l' | 'resize-r' | 'seek';

interface DragState {
  mode: DragMode;
  id?: string;
  grab: number;
  start: number;
  end: number;
  /** Scrubbing while the track was playing: start it again on release. */
  resume?: boolean;
  /** A lyric line or a structure part is being dragged. */
  kind?: 'line' | 'part';
}

const RULER = 26;
const WAVE_H = 76;
/** Structure track: the tagged parts of the song, like clips in an editor. */
const STRUCT_Y = RULER + WAVE_H + 6;
const STRUCT_H = 34;
const TRACK_Y = STRUCT_Y + STRUCT_H + 6;
const TRACK_H = 36;
const EDGE = 6;
/** Syllable row under each lyric block, like the word track in Sayatoo. */
const WORD_GAP = 3;
const WORD_H = 15;
/** Two lyric lanes: a second vocal can start before the first line ends. */
const LANE_GAP = 5;
const ROW_STEP = TRACK_H + WORD_GAP + WORD_H + LANE_GAP;
const ROWS: LyricRow[] = [0, 1];
const laneTop = (row: LyricRow) => TRACK_Y + row * ROW_STEP;
const wordTop = (row: LyricRow) => laneTop(row) + TRACK_H + WORD_GAP;
const H = TRACK_Y + ROW_STEP + TRACK_H + WORD_GAP + WORD_H + 6;

export const Timeline = memo(function Timeline(props: Props) {
  const { project, engine } = props;
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pxPerSec, setPxPerSec] = useState(80);
  const [scroll, setScroll] = useState(0);
  const [width, setWidth] = useState(900);
  const dragRef = useRef<DragState | null>(null);
  const hoverRef = useRef<{ id: string; zone: 'move' | 'resize-l' | 'resize-r' } | null>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const viewRef = useRef({ pxPerSec, scroll, width });
  viewRef.current = { pxPerSec, scroll, width };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    return () => ro.disconnect();
  }, []);

  // Draw loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    let raf = 0;

    const draw = () => {
      const { pxPerSec: pps, scroll: sc, width: w } = viewRef.current;
      const p = propsRef.current;
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(H * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, H);
      ctx.fillStyle = '#1b1b1e';
      ctx.fillRect(0, 0, w, H);

      // Ruler background
      ctx.fillStyle = '#232327';
      ctx.fillRect(0, 0, w, RULER);

      // Waveform band
      ctx.fillStyle = '#1e1e22';
      ctx.fillRect(0, RULER, w, WAVE_H);

      const peaks = p.engine.peaks;
      const binDur = 1 / p.engine.peaksPerSecond;
      if (peaks && peaks.length) {
        ctx.fillStyle = '#3f6f8f';
        for (let x = 0; x < w; x++) {
          const t = sc + x / pps;
          const bin = Math.floor(t / binDur);
          if (bin < 0 || bin >= peaks.length) continue;
          const amp = peaks[bin];
          const h = Math.max(1, Math.min(1, amp) * (WAVE_H - 8));
          ctx.fillRect(x, RULER + WAVE_H / 2 - h / 2, 1, h);
        }
        ctx.fillStyle = '#5b90b3';
        ctx.fillRect(0, RULER + WAVE_H / 2, w, 1);
      }

      // MIDI melody overlay: the notes of the selected channel, so the vocal
      // line can be lined up against the audio by eye.
      const midi = p.project.midi;
      if (midi) {
        const channelNotes = midi.notes.filter((n) => n.channel === midi.channel);
        if (channelNotes.length) {
          let low = 127;
          let high = 0;
          for (const n of channelNotes) {
            low = Math.min(low, n.pitch);
            high = Math.max(high, n.pitch);
          }
          if (high - low < 12) {
            const mid = (low + high) / 2;
            low = Math.floor(mid - 6);
            high = Math.ceil(mid + 6);
          }
          const span = Math.max(1, high - low);
          const top = RULER + 5;
          const band = WAVE_H - 10;
          const barH = Math.max(2, Math.min(5, band / (span + 1)));
          ctx.fillStyle = 'rgba(196, 154, 255, 0.62)';
          for (const n of channelNotes) {
            const x1 = (n.start - sc) * pps;
            const x2 = (n.end - sc) * pps;
            if (x2 < 0 || x1 > w) continue;
            const y = top + (1 - (n.pitch - low) / span) * (band - barH);
            ctx.fillRect(x1, y, Math.max(1, x2 - x1), barH);
          }
        }
      }

      // Ruler ticks
      const step = pps > 120 ? 1 : pps > 60 ? 2 : pps > 30 ? 5 : pps > 14 ? 10 : 30;
      const first = Math.floor(sc / step) * step;
      ctx.font = '11px Consolas, monospace';
      ctx.textBaseline = 'middle';
      for (let t = first; t < sc + w / pps + step; t += step) {
        const x = (t - sc) * pps;
        if (x < -80 || x > w + 80) continue;
        ctx.strokeStyle = '#3a3a40';
        ctx.beginPath();
        ctx.moveTo(x + 0.5, RULER - 6);
        ctx.lineTo(x + 0.5, RULER);
        ctx.stroke();
        ctx.fillStyle = '#84848d';
        ctx.fillText(formatTime(t, false), x + 4, 12);
        // second ticks
        for (let k = 1; k < step; k++) {
          const xs = x + (k * pps) / step;
          if (xs > w) break;
          ctx.strokeStyle = '#2e2e34';
          ctx.beginPath();
          ctx.moveTo(xs + 0.5, RULER - 3);
          ctx.lineTo(xs + 0.5, RULER);
          ctx.stroke();
        }
      }

      // Track lanes
      ctx.fillStyle = '#232327';
      ctx.fillRect(0, RULER + WAVE_H, w, H - RULER - WAVE_H);

      // Structure track: one block per part, draggable and trimmable.
      ctx.fillStyle = '#211c26';
      ctx.fillRect(0, STRUCT_Y - 3, w, STRUCT_H + 6);
      ctx.fillStyle = '#4b3f5e';
      ctx.fillRect(0, STRUCT_Y - 3, w, 1);
      {
        const parts = p.project.songInfo?.parts ?? [];
        if (!parts.length) {
          ctx.fillStyle = '#6a6a73';
          ctx.font = '11px "Segoe UI", Arial, sans-serif';
          ctx.textBaseline = 'middle';
          ctx.fillText('Structure — add parts in Tools → Song info & structure…', 8, STRUCT_Y + STRUCT_H / 2);
        }
        for (const part of parts) {
          const x1 = (part.start - sc) * pps;
          const x2 = (part.end - sc) * pps;
          if (x2 < -4 || x1 > w + 4) continue;
          const bw = Math.max(4, x2 - x1);
          const hovered = hoverRef.current?.id === part.id;
          ctx.fillStyle = hovered ? '#e6a4f2' : '#d78ce6';
          ctx.fillRect(x1, STRUCT_Y, bw, STRUCT_H);
          ctx.strokeStyle = hovered ? '#ffffff' : '#f0bdf8';
          ctx.lineWidth = 1;
          ctx.strokeRect(x1 + 0.5, STRUCT_Y + 0.5, Math.max(1, bw - 1), STRUCT_H - 1);
          ctx.save();
          ctx.beginPath();
          ctx.rect(x1 + 1, STRUCT_Y, Math.max(0, bw - 2), STRUCT_H);
          ctx.clip();
          const img = tagImage(part.tag);
          let tx = x1 + 5;
          if (img && bw > 22) {
            ctx.drawImage(img, x1 + 4, STRUCT_Y + (STRUCT_H - 16) / 2, 16, 16);
            tx = x1 + 24;
          }
          ctx.fillStyle = '#2a1030';
          ctx.font = '600 11px "Segoe UI", Arial, sans-serif';
          ctx.textBaseline = 'middle';
          if (bw > 30) ctx.fillText(tagLabel(part.tag), tx, STRUCT_Y + STRUCT_H / 2 + 0.5);
          ctx.restore();
        }
      }
      for (const row of ROWS) {
        ctx.fillStyle = row === 0 ? '#202024' : '#26212c';
        ctx.fillRect(0, laneTop(row) - 3, w, ROW_STEP - LANE_GAP + 3);
        ctx.fillStyle = row === 0 ? '#34343b' : '#4b3f5e';
        ctx.fillRect(0, laneTop(row) - 3, w, 1);
      }

      // Lyric blocks
      const now = p.engine.currentTime;
      p.project.lines.forEach((line, i) => {
        const x1 = (line.start - sc) * pps;
        const x2 = (line.end - sc) * pps;
        if (x2 < -4 || x1 > w + 4) return;
        const wBlock = Math.max(4, x2 - x1);
        const row = rowOf(line);
        const by = laneTop(row);
        const wy = wordTop(row);
        const selected = line.id === p.selectedId;
        const active = now >= line.start && now < line.end;

        const grad = ctx.createLinearGradient(0, by, 0, by + TRACK_H);
        if (selected) {
          grad.addColorStop(0, '#3f7ad1');
          grad.addColorStop(1, '#2b5a9e');
        } else if (active) {
          grad.addColorStop(0, '#4a7f5f');
          grad.addColorStop(1, '#356048');
        } else {
          grad.addColorStop(0, '#3b3b42');
          grad.addColorStop(1, '#303036');
        }
        ctx.fillStyle = grad;
        const r = 3;
        const bx = x1;
        const bw = wBlock;
        const bh = TRACK_H;
        ctx.beginPath();
        ctx.moveTo(bx + r, by);
        ctx.lineTo(bx + bw - r, by);
        ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
        ctx.lineTo(bx + bw, by + bh - r);
        ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
        ctx.lineTo(bx + r, by + bh);
        ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
        ctx.lineTo(bx, by + r);
        ctx.quadraticCurveTo(bx, by, bx + r, by);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = selected ? '#7db0f7' : '#4a4a52';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (row === 1) {
          ctx.fillStyle = 'rgba(174,144,240,0.85)';
          ctx.fillRect(bx + 1, by + 1, 3, bh - 2);
        }

        // Per-syllable ticks inside the block.
        if (line.words.length > 1) {
          ctx.strokeStyle = selected ? 'rgba(255,255,255,0.24)' : 'rgba(255,255,255,0.12)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (const word of line.words) {
            const wx = (word.start - sc) * pps;
            if (wx <= bx + 1 || wx >= bx + bw - 1) continue;
            ctx.moveTo(wx + 0.5, by + 14);
            ctx.lineTo(wx + 0.5, by + bh - 4);
          }
          ctx.stroke();
        }

        // karaoke progress (follows syllable timings when they exist)
        if (active && line.end > line.start) {
          let pct: number;
          if (line.words.length > 1) {
            let done = 0;
            let total = 0;
            for (const word of line.words) {
              const len = Math.max(0.01, word.end - word.start);
              total += len;
              if (now >= word.end) done += len;
              else if (now > word.start) done += now - word.start;
            }
            pct = clamp(done / Math.max(0.01, total), 0, 1);
          } else {
            pct = clamp((now - line.start) / (line.end - line.start), 0, 1);
          }
          ctx.fillStyle = 'rgba(125, 200, 150, 0.35)';
          ctx.fillRect(bx + 1, by + bh - 5, Math.max(0, (bw - 2) * pct), 4);
        }

        // label
        if (bw > 26) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(bx + 5, by, Math.max(0, bw - 10), bh);
          ctx.clip();
          ctx.fillStyle = selected ? '#eaf1ff' : '#cfcfd6';
          ctx.font = '11px "Segoe UI", Arial, sans-serif';
          ctx.textBaseline = 'top';
          ctx.fillText(`${i + 1}`, bx + 6, by + 5);
          ctx.fillStyle = selected ? '#ffffff' : '#b9b9c2';
          ctx.fillText(line.text.slice(0, 60) || '…', bx + 6 + (i >= 9 ? 16 : 9) + 4, by + 5);
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.font = '10px Consolas, monospace';
          ctx.fillText(formatTime(line.start), bx + 6, by + 21);
          ctx.restore();
        }

        // Syllable row: every timed word gets its own cell and fills as it is sung.
        if (line.words.length > 1) {
          ctx.font = '10px "Segoe UI", Arial, sans-serif';
          ctx.textBaseline = 'middle';
          for (const word of line.words) {
            const wx1 = (word.start - sc) * pps;
            const wx2 = (word.end - sc) * pps;
            if (wx2 < -2 || wx1 > w + 2) continue;
            const ww = Math.max(2, wx2 - wx1 - 1);
            const singing = now >= word.start && now < word.end;
            ctx.fillStyle = singing ? '#4f8a63' : selected ? '#3d5f8d' : row === 0 ? '#3a3a42' : '#443a55';
            ctx.fillRect(wx1, wy, ww, WORD_H);
            ctx.strokeStyle = singing ? '#8fd4a6' : selected ? 'rgba(160,200,255,0.45)' : 'rgba(255,255,255,0.12)';
            ctx.lineWidth = 1;
            ctx.strokeRect(wx1 + 0.5, wy + 0.5, Math.max(1, ww - 1), WORD_H - 1);
            if (ww > 15) {
              ctx.save();
              ctx.beginPath();
              ctx.rect(wx1 + 2, wy, ww - 4, WORD_H);
              ctx.clip();
              ctx.fillStyle = singing ? '#eafff0' : selected ? '#e6eeff' : '#c9c9d2';
              ctx.fillText(word.text, wx1 + 3, wy + WORD_H / 2 + 0.5);
              ctx.restore();
            }
          }
        }
      });

      // Playhead
      const px = (p.engine.currentTime - sc) * pps;
      if (px >= -1 && px <= w + 1) {
        ctx.strokeStyle = '#e5a13a';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px + 0.5, 0);
        ctx.lineTo(px + 0.5, H);
        ctx.stroke();
        ctx.fillStyle = '#e5a13a';
        ctx.beginPath();
        ctx.moveTo(px - 5, 0);
        ctx.lineTo(px + 5, 0);
        ctx.lineTo(px, 7);
        ctx.closePath();
        ctx.fill();
      }

      // Auto-follow while playing
      if (p.engine.playing) {
        const t = p.engine.currentTime;
        if (t > sc + (w / pps) * 0.85 || t < sc) {
          const nextScroll = Math.max(0, t - (w / pps) * 0.2);
          if (Math.abs(nextScroll - sc) > 0.05) setScroll(nextScroll);
        }
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  /* ------------------------------------------------------------ pointer */

  const posFromEvent = (e: { clientX: number; clientY: number }) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { pxPerSec: pps, scroll: sc } = viewRef.current;
    return { x, y, time: sc + x / pps };
  };

  const wordRowAt = (y: number): LyricRow | null => {
    for (const row of ROWS) {
      if (y >= wordTop(row) - 2 && y <= wordTop(row) + WORD_H + 2) return row;
    }
    return null;
  };

  const blockRowAt = (y: number): LyricRow | null => {
    for (const row of ROWS) {
      if (y >= laneTop(row) && y <= laneTop(row) + TRACK_H) return row;
    }
    return null;
  };

  const hitWord = (x: number, y: number) => {
    const row = wordRowAt(y);
    if (row == null) return null;
    const { pxPerSec: pps, scroll: sc } = viewRef.current;
    const lines = propsRef.current.project.lines;
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (rowOf(line) !== row) continue;
      if (line.words.length < 2) continue;
      for (let wi = 0; wi < line.words.length; wi++) {
        const word = line.words[wi];
        const x1 = (word.start - sc) * pps;
        const x2 = (word.end - sc) * pps;
        if (x >= x1 && x <= x2) return { line, word, index: wi };
      }
    }
    return null;
  };

  const hitPart = (x: number, y: number) => {
    if (y < STRUCT_Y || y > STRUCT_Y + STRUCT_H) return null;
    const { pxPerSec: pps, scroll: sc } = viewRef.current;
    const parts = propsRef.current.project.songInfo?.parts ?? [];
    for (let i = parts.length - 1; i >= 0; i--) {
      const part = parts[i];
      const x1 = (part.start - sc) * pps;
      const x2 = (part.end - sc) * pps;
      if (x >= x1 && x <= x2) {
        if (x - x1 < EDGE) return { part, zone: 'resize-l' as const };
        if (x2 - x < EDGE) return { part, zone: 'resize-r' as const };
        return { part, zone: 'move' as const };
      }
    }
    return null;
  };

  const hitTest = (x: number, y: number) => {
    const { pxPerSec: pps, scroll: sc } = viewRef.current;
    const row = blockRowAt(y);
    if (row == null) return null;
    const lines = propsRef.current.project.lines;
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (rowOf(l) !== row) continue;
      const x1 = (l.start - sc) * pps;
      const x2 = (l.end - sc) * pps;
      if (x >= x1 && x <= x2) {
        if (x - x1 < EDGE) return { line: l, zone: 'resize-l' as const };
        if (x2 - x < EDGE) return { line: l, zone: 'resize-r' as const };
        return { line: l, zone: 'move' as const };
      }
    }
    return null;
  };

  const onPointerDown = (e: ReactPointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const { y, time } = posFromEvent(e);
    if (y < RULER) {
      const engine = propsRef.current.engine;
      const wasPlaying = engine.playing;
      // Scrub with the audio parked so dragging does not restart the buffer on
      // every pointer move; playback resumes where the drag ends.
      if (wasPlaying) engine.pause();
      dragRef.current = { mode: 'seek', grab: 0, start: 0, end: 0, resume: wasPlaying };
      propsRef.current.onSeek(Math.max(0, time));
      return;
    }
    const { x } = posFromEvent(e);
    // Structure track: drag a part to retime it, drag its edges to trim.
    const partHit = hitPart(x, y);
    if (partHit) {
      dragRef.current = {
        kind: 'part',
        mode: partHit.zone,
        id: partHit.part.id,
        grab: time - partHit.part.start,
        start: partHit.part.start,
        end: partHit.part.end,
      };
      return;
    }
    // Clicking a syllable cell jumps straight to that syllable.
    const wordHit = hitWord(x, y);
    if (wordHit) {
      dragRef.current = null;
      propsRef.current.onSelect(wordHit.line.id);
      propsRef.current.onSeek(Math.max(0, wordHit.word.start));
      return;
    }
    const hit = hitTest(x, y);
    if (hit) {
      propsRef.current.onSelect(hit.line.id);
      dragRef.current = {
        kind: 'line',
        mode: hit.zone,
        id: hit.line.id,
        grab: time - hit.line.start,
        start: hit.line.start,
        end: hit.line.end,
      };
      return;
    }
    const wasPlaying = propsRef.current.engine.playing;
    if (wasPlaying) propsRef.current.engine.pause();
    dragRef.current = { mode: 'seek', grab: 0, start: 0, end: 0, resume: wasPlaying };
    propsRef.current.onSeek(Math.max(0, time));
    propsRef.current.onSelect(null);
  };

  const onPointerMove = (e: ReactPointerEvent) => {
    const { x, y, time } = posFromEvent(e);
    const drag = dragRef.current;
    if (!drag) {
      const partHit = hitPart(x, y);
      if (partHit) hoverRef.current = { id: partHit.part.id, zone: partHit.zone };
      else {
        const hit = hitTest(x, y);
        hoverRef.current = hit ? { id: hit.line.id, zone: hit.zone } : null;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const overWord = hitWord(x, y);
        const hit = partHit ?? hitTest(x, y);
        canvas.style.cursor = overWord ? 'pointer' : hit ? (hit.zone === 'move' ? 'grab' : 'ew-resize') : 'default';
      }
      return;
    }
    if (drag.mode === 'seek') {
      propsRef.current.onSeek(Math.max(0, time));
      return;
    }
    if (!drag.id) return;
    if (drag.kind === 'part') {
      const parts = propsRef.current.project.songInfo?.parts;
      const part = parts?.find((pt) => pt.id === drag.id);
      if (!parts || !part) return;
      let next: StructurePart;
      if (drag.mode === 'move') {
        const dur = drag.end - drag.start;
        const start = Math.max(0, time - drag.grab);
        next = { ...part, start, end: start + dur };
      } else if (drag.mode === 'resize-l') {
        next = { ...part, start: clamp(time, 0, part.end - 0.1) };
      } else {
        next = { ...part, end: Math.max(part.start + 0.1, time) };
      }
      propsRef.current.onUpdateParts?.(parts.map((pt) => (pt.id === part.id ? next : pt)));
      return;
    }
    const line = propsRef.current.project.lines.find((l) => l.id === drag!.id);
    if (!line) return;

    if (drag.mode === 'move') {
      const dur = drag.end - drag.start;
      const start = Math.max(0, time - drag.grab);
      propsRef.current.onUpdateLine(line.id, { start, end: start + dur });
    } else if (drag.mode === 'resize-l') {
      const start = clamp(time, 0, line.end - 0.1);
      propsRef.current.onUpdateLine(line.id, { start });
    } else if (drag.mode === 'resize-r') {
      const end = Math.max(line.start + 0.1, time);
      propsRef.current.onUpdateLine(line.id, { end });
    }
  };

  const endDrag = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (drag?.mode === 'seek' && drag.resume) propsRef.current.engine.play();
  };

  const onWheel = (e: ReactWheelEvent) => {
    e.preventDefault();
    const rect = canvasRef.current!.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { pxPerSec: pps, scroll: sc } = viewRef.current;
    if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const anchorTime = sc + x / pps;
      const factor = e.deltaY > 0 ? 0.9 : 1.1;
      const next = clamp(pps * factor, 14, 700);
      setPxPerSec(next);
      setScroll(Math.max(0, anchorTime - x / next));
    } else {
      setScroll(Math.max(0, sc + e.deltaX / pps));
    }
  };

  const zoom = (factor: number) => {
    const { pxPerSec: pps, width: w } = viewRef.current;
    const centerTime = viewRef.current.scroll + w / 2 / pps;
    const next = clamp(pps * factor, 14, 700);
    setPxPerSec(next);
    setScroll(Math.max(0, centerTime - w / 2 / next));
  };

  const fit = () => {
    const dur = Math.max(5, propsRef.current.engine.duration || 30);
    const w = viewRef.current.width;
    setPxPerSec(clamp((w - 20) / dur, 14, 700));
    setScroll(0);
  };

  return (
    <div className="bottom">
      <div className="tl-toolbar">
        <span>Timeline</span>
        <span className="sep" />
        <button onClick={() => zoom(0.75)} title="Zoom out">
          −
        </button>
        <button onClick={() => zoom(1.33)} title="Zoom in">
          +
        </button>
        <button onClick={fit}>Fit</button>
        <span className="sep" />
        <span>Sync:</span>
        <button
          className={props.tapMode === 'line' ? 'on' : ''}
          onClick={() => props.onTapMode(props.tapMode === 'line' ? 'off' : 'line')}
          title="Press Enter to stamp the line start at the playhead"
        >
          Line tap
        </button>
        <button
          className={props.tapMode === 'word' ? 'on' : ''}
          onClick={() => props.onTapMode(props.tapMode === 'word' ? 'off' : 'word')}
          title="Press Enter to stamp each syllable of the selected line"
        >
          Word tap
        </button>
        <button onClick={props.onTap} disabled={props.tapMode === 'off'}>
          Tap (Enter)
        </button>
        <span className="sep" />
        <button onClick={props.onAutoDistribute} title="Spread all lines evenly over the audio">
          Auto spread
        </button>
        <button onClick={props.onGenerateWords} title="Give every syllable of the selected line its own timing">
          Syllables
        </button>
        {project.midi && (
          <>
            <span className="sep" />
            <span>Melody:</span>
            <select
              value={project.midi.channel}
              title="Which MIDI channel is drawn over the waveform"
              onChange={(e) => props.onMidiChannel?.(Number(e.target.value))}
            >
              {project.midi.channels.map((c) => (
                <option key={c.channel} value={c.channel}>
                  {`Ch ${c.channel + 1} · ${channelInstrument(c)} (${c.notes})`}
                </option>
              ))}
              {project.midi.channels.every((c) => c.channel !== project.midi!.channel) && (
                <option value={project.midi.channel}>{`Ch ${project.midi.channel + 1}`}</option>
              )}
            </select>
          </>
        )}
        <span className="tl-hint">Drag blocks or structure parts to retime · edges to trim · wheel to zoom · double-click a syllable to edit</span>
      </div>
      <div className="tl-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onWheel={onWheel}
          onDoubleClick={(e) => {
            const { x, y } = posFromEvent(e);
            const wordHit = hitWord(x, y);
            if (wordHit && propsRef.current.onEditWord) {
              propsRef.current.onEditWord(wordHit.line.id, wordHit.index);
              return;
            }
            const id = propsRef.current.selectedId;
            const line = propsRef.current.project.lines.find((l) => l.id === id);
            if (line) propsRef.current.onSeek(line.start);
          }}
        />
      </div>
    </div>
  );
});
