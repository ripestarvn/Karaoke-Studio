import { useEffect, useRef, useState } from 'react';

export interface ExportChoice {
  /** Output picture height in pixels (480, 720, 1080, 1440 or 2160). */
  height: number;
  fps: number;
  /** Container extension: mp4, mov, mkv or webm. */
  format: string;
}

interface Props {
  stage: 'options' | 'progress';
  progress: number;
  /** True when the desktop ffmpeg renderer is used. */
  offline: boolean;
  /** Project width / height, so the output size keeps the project shape. */
  aspect: number;
  onStart: (choice: ExportChoice) => void;
  onCancel: () => void;
  onClose: () => void;
}

const RESOLUTIONS = [
  { height: 480, label: '480p', note: 'SD' },
  { height: 720, label: '720p', note: 'HD' },
  { height: 1080, label: '1080p', note: 'Full HD' },
  { height: 1440, label: '1440p', note: '2K' },
  { height: 2160, label: '2160p', note: '4K' },
];

const FPS_OPTIONS = [24, 25, 30, 50, 60];

const FORMATS = [
  { ext: 'mp4', label: 'MP4', note: 'H.264 + AAC' },
  { ext: 'mov', label: 'MOV', note: 'H.264 + AAC' },
  { ext: 'mkv', label: 'MKV', note: 'H.264 + AAC' },
  { ext: 'webm', label: 'WebM', note: 'VP9 + Opus' },
];

function outputSize(height: number, aspect: number): { width: number; height: number } {
  const ratio = Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9;
  const width = Math.max(16, Math.round((height * ratio) / 2) * 2);
  return { width, height };
}

function formatTime(totalSeconds: number): string {
  const s = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** Export options first, then the same window shows the render progress. */
export function ExportVideoDialog({ stage, progress, offline, aspect, onStart, onCancel, onClose }: Props) {
  const [height, setHeight] = useState(1080);
  const [fps, setFps] = useState(30);
  const [format, setFormat] = useState('mp4');

  const startRef = useRef<number | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (stage !== 'progress') {
      startRef.current = null;
      return;
    }
    if (progress > 0 && startRef.current === null) startRef.current = Date.now();
    const id = window.setInterval(() => setTick((t) => t + 1), 500);
    return () => window.clearInterval(id);
  }, [stage, progress]);

  const size = outputSize(height, aspect);
  const p = Math.max(0, Math.min(1, progress));
  const percent = Math.round(p * 100);
  const elapsed = startRef.current ? (Date.now() - startRef.current) / 1000 : 0;
  const remaining = startRef.current && p > 0.001 ? Math.max(0, (elapsed * (1 - p)) / p) : null;

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && stage === 'options') onClose();
      }}
    >
      <div className="dialog" style={{ width: 520 }}>
        {stage === 'options' ? (
          <>
            <h2>Export video</h2>
            <div className="body">
              <div className="field">
                <label>Resolution</label>
                <div className="ctl">
                  <select value={height} onChange={(e) => setHeight(Number(e.target.value))}>
                    {RESOLUTIONS.map((r) => (
                      <option key={r.height} value={r.height}>
                        {r.label} — {r.note}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Frame rate</label>
                <div className="ctl">
                  <select value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                    {FPS_OPTIONS.map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="field">
                <label>File type</label>
                <div className="ctl">
                  <select value={format} onChange={(e) => setFormat(e.target.value)}>
                    {FORMATS.map((f) => (
                      <option key={f.ext} value={f.ext} disabled={!offline && f.ext !== 'mp4' && f.ext !== 'webm'}>
                        {f.label} — {f.note}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="muted">
                Output: {size.width} × {size.height} at {fps} fps, .{format}
                {offline ? '' : ' (the browser build records in real time and saves WebM or MP4)'}.
              </div>
            </div>
            <div className="foot">
              <button onClick={onClose}>Cancel</button>
              <button className="primary" onClick={() => onStart({ height, fps, format })}>
                Export
              </button>
            </div>
          </>
        ) : (
          <>
            <h2>Rendering video…</h2>
            <div className="body">
              <div className="muted">
                {offline
                  ? 'Every frame is drawn and piped straight into ffmpeg, so the audio and the lyrics stay frame-accurate even if this window is in the background.'
                  : 'The composition is rendered in real time so the audio stays perfectly in sync. Keep this window in the foreground until it finishes.'}
              </div>
              <div className="export-percent">{percent}%</div>
              <div className="progress">
                <div style={{ width: `${percent}%` }} />
              </div>
              <div className="export-times">
                <span>Exported: {percent}%</span>
                <span>
                  {remaining === null
                    ? p > 0
                      ? 'Estimating time…'
                      : 'Preparing…'
                    : `Time left: ${formatTime(remaining)}`}
                </span>
              </div>
            </div>
            <div className="foot">
              <button onClick={onCancel}>Cancel</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
