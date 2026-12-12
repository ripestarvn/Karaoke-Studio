import { useEffect, useRef, useState } from 'react';
import type { AudioEngine } from '../lib/audioEngine';
import { drawFrame } from '../lib/renderer';
import type { BackgroundMedia, Project } from '../types';

interface Props {
  project: Project;
  background: BackgroundMedia;
  engine: AudioEngine;
  hasLines: boolean;
  /** Click in project pixels, used by the MIDI channel card. */
  onCanvasClick?: (x: number, y: number) => void;
}

export function Preview({ project, background, engine, hasLines, onCanvasClick }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const projectRef = useRef(project);
  const bgRef = useRef(background);
  projectRef.current = project;
  bgRef.current = background;

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      setBox({ w: Math.max(0, r.width - 28), h: Math.max(0, r.height - 28) });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    let raf = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const loop = () => {
      const p = projectRef.current;
      if (canvas.width !== p.style.width || canvas.height !== p.style.height) {
        canvas.width = p.style.width;
        canvas.height = p.style.height;
      }
      if (ctx) drawFrame(ctx, p, bgRef.current, engine.currentTime, { checker: true, interactive: true });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  const aspect = project.style.width / project.style.height;
  let stageW = box.w;
  let stageH = stageW / aspect;
  if (stageH > box.h) {
    stageH = box.h;
    stageW = stageH * aspect;
  }

  return (
    <div className="stage-wrap" ref={wrapRef}>
      <div className="stage" style={{ width: stageW, height: stageH }}>
        <canvas
          ref={canvasRef}
          width={project.style.width}
          height={project.style.height}
          onClick={(e) => {
            if (!onCanvasClick) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const x = ((e.clientX - rect.left) / rect.width) * project.style.width;
            const y = ((e.clientY - rect.top) / rect.height) * project.style.height;
            onCanvasClick(x, y);
          }}
        />
        {!hasLines && background.kind === 'none' && (
          <div className="stage-empty">
            <strong>Import lyrics to get started</strong>
            <span>File → Import Lyrics (SRT / LRC / TTML / TXT) or paste them</span>
          </div>
        )}
      </div>
    </div>
  );
}
