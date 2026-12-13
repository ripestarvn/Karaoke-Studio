import { memo, useEffect, useState, type ReactNode } from 'react';
import { fontBridgeAvailable, loadInstalledFonts } from '../lib/fonts';
import {
  midiViewOf,
  type Align,
  type FillMode,
  type LineTransition,
  type MidiView,
  type Project,
  type RowLayout,
  type Style,
} from '../types';

interface Props {
  project: Project;
  onStyle: (patch: Partial<Style>) => void;
}

const FONTS = [
  'Segoe UI',
  'Arial',
  'Tahoma',
  'Verdana',
  'Trebuchet MS',
  'Times New Roman',
  'Georgia',
  'Impact',
  'Roboto',
  'Noto Sans',
  'Noto Sans Vietnamese',
  'Microsoft YaHei',
];

const PRESETS: { label: string; w: number; h: number }[] = [
  { label: 'HD 1920×1080', w: 1920, h: 1080 },
  { label: 'HD 1280×720', w: 1280, h: 720 },
  { label: '4K 3840×2160', w: 3840, h: 2160 },
  { label: 'Square 1080×1080', w: 1080, h: 1080 },
  { label: 'Vertical 1080×1920', w: 1080, h: 1920 },
];

function Num({
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <input
      type="number"
      value={Number.isFinite(value) ? value : 0}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const v = Number(e.target.value);
        if (Number.isFinite(v)) onChange(v);
      }}
    />
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="ctl">{children}</div>
    </div>
  );
}

/** Solid / Linear Gradient / Radial Gradient, the fill styles of the Sayatoo engine. */
function FillModeRow({ value, onChange }: { value: FillMode; onChange: (m: FillMode) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value as FillMode)}>
      <option value="solid">Solid</option>
      <option value="linear">Linear gradient</option>
      <option value="radial">Radial gradient</option>
    </select>
  );
}

export const Inspector = memo(function Inspector({ project, onStyle }: Props) {
  const [tab, setTab] = useState<'basic' | 'text' | 'effects'>('basic');
  /** Systems fonts of this computer, merged with the built-in suggestions. */
  const [systemFonts, setSystemFonts] = useState<string[]>([]);

  useEffect(() => {
    if (!fontBridgeAvailable()) return;
    let alive = true;
    void loadInstalledFonts().then((fonts) => {
      if (alive) setSystemFonts(fonts);
    });
    return () => {
      alive = false;
    };
  }, []);

  const fontChoices = systemFonts.length
    ? [...FONTS, ...systemFonts.filter((f) => !FONTS.includes(f))]
    : FONTS;
  const s = project.style;
  const gradient = s.baseFill !== 'solid' || s.highlightFill !== 'solid';

  /** Placement of a row, falling back to the shared layout when it is not set. */
  const rowLayout = (i: 0 | 1): RowLayout =>
    s.rows?.[i] ?? { align: s.align, x: s.posX, y: s.posY + i * s.fontSize * s.lineGap };

  const setRow = (i: 0 | 1, patch: Partial<RowLayout>) => {
    const next: [RowLayout, RowLayout] = s.rows
      ? [{ ...s.rows[0] }, { ...s.rows[1] }]
      : [rowLayout(0), rowLayout(1)];
    next[i] = { ...next[i], ...patch };
    onStyle({ rows: next });
  };

  return (
    <div className="panel right">
      <div className="tabs">
        <button className={tab === 'basic' ? 'on' : ''} onClick={() => setTab('basic')}>
          Basic
        </button>
        <button className={tab === 'text' ? 'on' : ''} onClick={() => setTab('text')}>
          Text
        </button>
        <button className={tab === 'effects' ? 'on' : ''} onClick={() => setTab('effects')}>
          Effects
        </button>
      </div>
      <div className="inspector-body">
        {tab === 'basic' && (
          <>
            <details className="group" open>
              <summary>Screen</summary>
              <Row label="Preset">
                <select
                  value={`${s.width}x${s.height}`}
                  onChange={(e) => {
                    const [w, h] = e.target.value.split('x').map(Number);
                    onStyle({
                      width: w,
                      height: h,
                      posX: w / 2,
                      posY: Math.round(h * 0.76),
                      fontSize: Math.max(14, Math.round((w / 1920) * project.style.fontSize)),
                      // Row positions are in project pixels, so scale them with the canvas.
                      rows: s.rows
                        ? [
                            {
                              align: s.rows[0].align,
                              x: Math.round((s.rows[0].x * w) / s.width),
                              y: Math.round((s.rows[0].y * h) / s.height),
                            },
                            {
                              align: s.rows[1].align,
                              x: Math.round((s.rows[1].x * w) / s.width),
                              y: Math.round((s.rows[1].y * h) / s.height),
                            },
                          ]
                        : undefined,
                    });
                  }}
                >
                  <option value="custom">
                    {s.width}×{s.height} (custom)
                  </option>
                  {PRESETS.map((p) => (
                    <option key={p.label} value={`${p.w}x${p.h}`}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label="Width">
                <Num value={s.width} min={320} max={7680} onChange={(v) => onStyle({ width: v })} />
              </Row>
              <Row label="Height">
                <Num value={s.height} min={240} max={4320} onChange={(v) => onStyle({ height: v })} />
              </Row>
              <Row label="Background colour">
                <input
                  type="color"
                  value={s.bgColor}
                  onChange={(e) => onStyle({ bgColor: e.target.value })}
                />
                <span className="unit">{s.bgColor}</span>
              </Row>
              <Row label="Background dim">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={s.bgDim}
                  onChange={(e) => onStyle({ bgDim: Number(e.target.value) })}
                />
                <span className="unit">{Math.round(s.bgDim * 100)}%</span>
              </Row>
            </details>

            <details className="group" open>
              <summary>Layout</summary>
              <Row label="Align">
                <select value={s.align} onChange={(e) => onStyle({ align: e.target.value as Style['align'] })}>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                  <option value="right">Right</option>
                </select>
              </Row>
              <Row label="Position X">
                <Num value={s.posX} onChange={(v) => onStyle({ posX: v })} />
              </Row>
              <Row label="Position Y">
                <Num value={s.posY} onChange={(v) => onStyle({ posY: v })} />
              </Row>
              <Row label="Row gap">
                <Num value={s.lineGap} step={0.1} onChange={(v) => onStyle({ lineGap: v })} />
                <span className="unit">× font</span>
              </Row>
              <Row label="Next line">
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={s.showNext}
                    onChange={(e) => onStyle({ showNext: e.target.checked })}
                  />
                  show preview
                </label>
              </Row>
            </details>

            <details className="group" open>
              <summary>Row layout (two rows)</summary>
              {([0, 1] as const).map((i) => {
                const place = rowLayout(i);
                return (
                  <div key={i} className="row-group">
                    <div className="row-group-title">Row {i + 1}</div>
                    <Row label="Align">
                      <select
                        value={place.align}
                        onChange={(e) => setRow(i, { align: e.target.value as Align })}
                      >
                        <option value="left">Left</option>
                        <option value="center">Center</option>
                        <option value="right">Right</option>
                      </select>
                    </Row>
                    <Row label="Position X">
                      <Num value={place.x} onChange={(v) => setRow(i, { x: v })} />
                    </Row>
                    <Row label="Position Y">
                      <Num value={place.y} onChange={(v) => setRow(i, { y: v })} />
                    </Row>
                    <Row label="Singer">
                      <input
                        value={place.label ?? ''}
                        placeholder={`Row ${i + 1}`}
                        onChange={(e) => setRow(i, { label: e.target.value || undefined })}
                      />
                    </Row>
                    <Row label="Text color">
                      <input
                        type="color"
                        value={place.baseColor ?? s.baseColor}
                        onChange={(e) => setRow(i, { baseColor: e.target.value })}
                      />
                      <span className="unit">{place.baseColor ?? 'shared'}</span>
                    </Row>
                    <Row label="Karaoke color">
                      <input
                        type="color"
                        value={place.highlightColor ?? s.highlightColor}
                        onChange={(e) => setRow(i, { highlightColor: e.target.value })}
                      />
                      <span className="unit">{place.highlightColor ?? 'shared'}</span>
                    </Row>
                    {(place.baseColor || place.highlightColor) && (
                      <Row label="Colours">
                        <button
                          type="button"
                          className="mini"
                          onClick={() => setRow(i, { baseColor: undefined, highlightColor: undefined })}
                        >
                          Use shared colours
                        </button>
                      </Row>
                    )}
                  </div>
                );
              })}
              <Row label="Preset">
                <button
                  type="button"
                  className="mini"
                  onClick={() =>
                    onStyle({
                      rows: [
                        { align: 'left', x: Math.round(s.width * 0.064), y: Math.round(s.height * 0.722) },
                        { align: 'right', x: Math.round(s.width * 0.936), y: Math.round(s.height * 0.855) },
                      ],
                    })
                  }
                >
                  Row 1 left · Row 2 right
                </button>
              </Row>
              {s.rows && (
                <Row label="Shared">
                  <button type="button" className="mini" onClick={() => onStyle({ rows: undefined })}>
                    Back to one shared position
                  </button>
                </Row>
              )}
            </details>
          </>
        )}

        {tab === 'text' && (
          <>
            <details className="group" open>
              <summary>Font</summary>
              <Row label="Family">
                <input
                  list="font-list"
                  value={s.fontFamily}
                  onChange={(e) => onStyle({ fontFamily: e.target.value })}
                />
                <datalist id="font-list">
                  {fontChoices.map((f) => (
                    <option key={f} value={f} />
                  ))}
                </datalist>
              </Row>
              <div className="muted">
                {systemFonts.length
                  ? `${systemFonts.length} fonts installed on this computer are available in the list.`
                  : 'Type any font name, or pick one installed on this computer.'}
              </div>
              <Row label="Size">
                <Num value={s.fontSize} min={8} max={400} onChange={(v) => onStyle({ fontSize: v })} />
                <span className="unit">px</span>
              </Row>
              <Row label="Weight">
                <select
                  value={s.fontWeight}
                  onChange={(e) => onStyle({ fontWeight: Number(e.target.value) })}
                >
                  <option value={400}>Regular</option>
                  <option value={600}>Semi bold</option>
                  <option value={700}>Bold</option>
                  <option value={800}>Extra bold</option>
                  <option value={900}>Black</option>
                </select>
              </Row>
              <Row label="Tracking">
                <input
                  type="range"
                  min={-5}
                  max={40}
                  step={0.5}
                  value={s.tracking}
                  onChange={(e) => onStyle({ tracking: Number(e.target.value) })}
                />
                <span className="unit">{s.tracking}px</span>
              </Row>
            </details>

            <details className="group" open>
              <summary>Fill (Solid / Gradient)</summary>
              <Row label="Text color">
                <input
                  type="color"
                  value={s.baseColor}
                  onChange={(e) => onStyle({ baseColor: e.target.value })}
                />
                <span className="unit">{s.baseColor}</span>
              </Row>
              <Row label="Fill mode">
                <FillModeRow value={s.baseFill} onChange={(m) => onStyle({ baseFill: m })} />
              </Row>
              {s.baseFill !== 'solid' && (
                <Row label="Second color">
                  <input
                    type="color"
                    value={s.baseColor2}
                    onChange={(e) => onStyle({ baseColor2: e.target.value })}
                  />
                  <span className="unit">{s.baseColor2}</span>
                </Row>
              )}
              <Row label="Karaoke color">
                <input
                  type="color"
                  value={s.highlightColor}
                  onChange={(e) => onStyle({ highlightColor: e.target.value })}
                />
                <span className="unit">{s.highlightColor}</span>
              </Row>
              <Row label="Karaoke fill">
                <FillModeRow value={s.highlightFill} onChange={(m) => onStyle({ highlightFill: m })} />
              </Row>
              {s.highlightFill !== 'solid' && (
                <Row label="Second color">
                  <input
                    type="color"
                    value={s.highlightColor2}
                    onChange={(e) => onStyle({ highlightColor2: e.target.value })}
                  />
                  <span className="unit">{s.highlightColor2}</span>
                </Row>
              )}
              {gradient && (
                <Row label="Angle">
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={5}
                    value={s.gradientAngle}
                    onChange={(e) => onStyle({ gradientAngle: Number(e.target.value) })}
                  />
                  <span className="unit">{s.gradientAngle}°</span>
                </Row>
              )}
            </details>

            <details className="group" open>
              <summary>Stroke</summary>
              <Row label="Enabled">
                <input
                  type="checkbox"
                  checked={s.strokeEnabled}
                  onChange={(e) => onStyle({ strokeEnabled: e.target.checked })}
                />
              </Row>
              <Row label="Color">
                <input
                  type="color"
                  value={s.strokeColor}
                  onChange={(e) => onStyle({ strokeColor: e.target.value })}
                />
              </Row>
              <Row label="Width">
                <input
                  type="range"
                  min={0}
                  max={14}
                  step={0.5}
                  value={s.strokeWidth}
                  onChange={(e) => onStyle({ strokeWidth: Number(e.target.value) })}
                />
                <span className="unit">{s.strokeWidth}</span>
              </Row>
            </details>

            <details className="group">
              <summary>Shadow</summary>
              <Row label="Enabled">
                <input
                  type="checkbox"
                  checked={s.shadowEnabled}
                  onChange={(e) => onStyle({ shadowEnabled: e.target.checked })}
                />
              </Row>
              <Row label="Color">
                <input
                  type="color"
                  value={s.shadowColor}
                  onChange={(e) => onStyle({ shadowColor: e.target.value })}
                />
              </Row>
              <Row label="Blur">
                <Num value={s.shadowBlur} min={0} max={100} onChange={(v) => onStyle({ shadowBlur: v })} />
              </Row>
              <Row label="Offset X">
                <Num value={s.shadowOffsetX} onChange={(v) => onStyle({ shadowOffsetX: v })} />
              </Row>
              <Row label="Offset Y">
                <Num value={s.shadowOffsetY} onChange={(v) => onStyle({ shadowOffsetY: v })} />
              </Row>
            </details>
          </>
        )}

        {tab === 'effects' && (
          <>
            <details className="group" open>
              <summary>Karaoke</summary>
              <Row label="Mode">
                <select
                  value={s.karaokeMode}
                  onChange={(e) => onStyle({ karaokeMode: e.target.value as Style['karaokeMode'] })}
                >
                  <option value="sweep">Sweep</option>
                  <option value="word">Per word</option>
                  <option value="none">None</option>
                </select>
              </Row>
              <Row label="Fade in">
                <Num value={s.fadeIn} min={0} max={2000} step={10} onChange={(v) => onStyle({ fadeIn: v })} />
                <span className="unit">ms</span>
              </Row>
              <Row label="Fade out">
                <Num value={s.fadeOut} min={0} max={2000} step={10} onChange={(v) => onStyle({ fadeOut: v })} />
                <span className="unit">ms</span>
              </Row>
              <Row label="Delay time">
                <Num value={s.delay} min={-2000} max={5000} step={10} onChange={(v) => onStyle({ delay: v })} />
                <span className="unit">ms</span>
              </Row>
            </details>

            <details className="group" open>
              <summary>Lyric timing</summary>
              <Row label="Show before">
                <Num
                  value={s.lineLeadIn}
                  min={0}
                  max={15}
                  step={0.5}
                  onChange={(v) => onStyle({ lineLeadIn: v })}
                />
                <span className="unit">s</span>
              </Row>
              <Row label="Keep after">
                <Num
                  value={s.holdTime}
                  min={0}
                  max={8}
                  step={0.1}
                  onChange={(v) => onStyle({ holdTime: v })}
                />
                <span className="unit">s</span>
              </Row>
              <Row label="Fade">
                <label className="chk">
                  <input
                    type="checkbox"
                    checked={s.fadeEnabled !== false}
                    onChange={(e) => onStyle({ fadeEnabled: e.target.checked })}
                  />
                  fade in / fade out
                </label>
              </Row>
              <div className="empty-hint" style={{ padding: '2px 2px 6px' }}>
                A line appears this many seconds early. After its last word it stays for the hold time,
                or less when the next line on that row comes sooner.
              </div>
            </details>

            {project.midi && (
              <details className="group" open>
                <summary>MIDI visualizer</summary>
                <Row label="View">
                  <select
                    value={midiViewOf(s)}
                    onChange={(e) => {
                      const view = e.target.value as MidiView;
                      // Keep the old switch in step, so an older build still
                      // shows the card instead of nothing.
                      onStyle({ midiView: view, showMidiVisualizer: view === 'channels' });
                    }}
                  >
                    <option value="off">off</option>
                    <option value="channels">channel card</option>
                    <option value="pianoRoll">piano roll</option>
                  </select>
                </Row>
                {midiViewOf(s) === 'pianoRoll' && (
                  <>
                    <Row label="Position">
                      <Num value={s.midiRollX ?? 96} min={0} max={7000} step={10} onChange={(v) => onStyle({ midiRollX: v })} />
                      <Num value={s.midiRollY ?? 620} min={0} max={4000} step={10} onChange={(v) => onStyle({ midiRollY: v })} />
                      <span className="unit">X / Y</span>
                    </Row>
                    <Row label="Size">
                      <Num value={s.midiRollW ?? 1728} min={160} max={7680} step={20} onChange={(v) => onStyle({ midiRollW: v })} />
                      <Num value={s.midiRollH ?? 300} min={80} max={2160} step={10} onChange={(v) => onStyle({ midiRollH: v })} />
                      <span className="unit">W / H</span>
                    </Row>
                    <Row label="Seconds ahead">
                      <Num
                        value={s.midiRollSeconds ?? 8}
                        min={2}
                        max={30}
                        step={1}
                        onChange={(v) => onStyle({ midiRollSeconds: Math.max(2, Math.min(30, v)) })}
                      />
                      <span className="unit">s</span>
                    </Row>
                    <Row label="Opacity">
                      <Num
                        value={s.midiRollOpacity ?? 1}
                        min={0.15}
                        max={1}
                        step={0.05}
                        onChange={(v) => onStyle({ midiRollOpacity: Math.max(0.15, Math.min(1, v)) })}
                      />
                    </Row>
                    <div className="empty-hint" style={{ padding: '2px 2px 6px' }}>
                      Time runs left to right and each instrument keeps its own colour. Muted channels
                      stay out of the roll. The roll goes into the rendered picture.
                    </div>
                  </>
                )}
                {midiViewOf(s) === 'channels' && (
                  <>
                <Row label="In the video">
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={s.midiVisInOutput === true}
                      onChange={(e) => onStyle({ midiVisInOutput: e.target.checked })}
                    />
                    draw the card in the render
                  </label>
                </Row>
                <Row label="Position">
                  <Num value={s.midiVisX ?? 24} min={0} max={4000} step={10} onChange={(v) => onStyle({ midiVisX: v })} />
                  <Num value={s.midiVisY ?? 24} min={0} max={4000} step={10} onChange={(v) => onStyle({ midiVisY: v })} />
                  <span className="unit">X / Y</span>
                </Row>
                <Row label="Size">
                  <Num
                    value={s.midiVisScale ?? 1}
                    min={0.4}
                    max={2.5}
                    step={0.1}
                    onChange={(v) => onStyle({ midiVisScale: Math.max(0.4, Math.min(2.5, v)) })}
                  />
                  <span className="unit">×</span>
                </Row>
                <Row label="Colour">
                  <input
                    type="color"
                    value={s.midiVisAccent ?? '#8b0d13'}
                    onChange={(e) => onStyle({ midiVisAccent: e.target.value })}
                  />
                </Row>
                <Row label="Opacity">
                  <Num
                    value={s.midiVisOpacity ?? 1}
                    min={0.2}
                    max={1}
                    step={0.05}
                    onChange={(v) => onStyle({ midiVisOpacity: Math.max(0.2, Math.min(1, v)) })}
                  />
                </Row>
                <div className="empty-hint" style={{ padding: '2px 2px 6px' }}>
                  Click a channel row in the preview to mute it. The card is a preview control; switch
                  on "draw the card in the render" to see it in the exported picture.
                </div>
                  </>
                )}
              </details>
            )}

            {project.midi && (
              <details className="group" open>
                <summary>Pitch guide</summary>
                <Row label="Show">
                  <label className="chk">
                    <input
                      type="checkbox"
                      checked={s.showNoteHighway}
                      onChange={(e) => onStyle({ showNoteHighway: e.target.checked })}
                    />
                    note highway
                  </label>
                </Row>
                <Row label="Position">
                  <Num value={s.guideX ?? 77} min={0} max={7000} step={10} onChange={(v) => onStyle({ guideX: v })} />
                  <Num value={s.guideY ?? 43} min={0} max={4000} step={10} onChange={(v) => onStyle({ guideY: v })} />
                  <span className="unit">X / Y</span>
                </Row>
                <Row label="Size">
                  <Num
                    value={s.guideW ?? 1766}
                    min={100}
                    max={7680}
                    step={20}
                    onChange={(v) => onStyle({ guideW: v })}
                  />
                  <Num
                    value={s.guideH ?? 173}
                    min={40}
                    max={2160}
                    step={10}
                    onChange={(v) => onStyle({ guideH: v })}
                  />
                  <span className="unit">W / H</span>
                </Row>
                <Row label="Notes">
                  <input
                    type="color"
                    value={s.guideColor ?? '#ff3caa'}
                    onChange={(e) => onStyle({ guideColor: e.target.value })}
                  />
                  <input
                    type="color"
                    value={s.guideActiveColor ?? '#ffd23c'}
                    onChange={(e) => onStyle({ guideActiveColor: e.target.value })}
                  />
                  <span className="unit">idle / at the line</span>
                </Row>
                <Row label="Opacity">
                  <Num
                    value={s.guideOpacity ?? 1}
                    min={0.15}
                    max={1}
                    step={0.05}
                    onChange={(v) => onStyle({ guideOpacity: Math.max(0.15, Math.min(1, v)) })}
                  />
                </Row>
                <div className="empty-hint" style={{ padding: '2px 2px 6px' }}>
                  The guide always goes into the rendered picture and follows the melody channel in the
                  timeline. The band moves right of the card when they overlap.
                </div>
              </details>
            )}

            <details className="group" open>
              <summary>Line transition</summary>
              <Row label="Type">
                <select
                  value={s.transition}
                  onChange={(e) => onStyle({ transition: e.target.value as LineTransition })}
                >
                  <option value="fade">Fade</option>
                  <option value="roll">Roll</option>
                  <option value="zoom">Zoom</option>
                  <option value="none">None</option>
                </select>
              </Row>
              <div className="empty-hint" style={{ padding: '2px 2px 6px' }}>
                Fade in / Fade out set how long the transition takes.
              </div>
            </details>

            <details className="group" open>
              <summary>Next line</summary>
              <Row label="Scale">
                <input
                  type="range"
                  min={0.4}
                  max={1}
                  step={0.01}
                  value={s.nextScale}
                  onChange={(e) => onStyle({ nextScale: Number(e.target.value) })}
                />
                <span className="unit">{Math.round(s.nextScale * 100)}%</span>
              </Row>
              <Row label="Opacity">
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={s.nextOpacity}
                  onChange={(e) => onStyle({ nextOpacity: Number(e.target.value) })}
                />
                <span className="unit">{Math.round(s.nextOpacity * 100)}%</span>
              </Row>
            </details>

            <div className="empty-hint" style={{ padding: '8px 2px' }}>
              Karaoke color follows the word timings. Use <b>Tools → Generate syllables</b> to give
              every syllable its own slot, then fine tune in <b>Word tap</b> mode.
            </div>
          </>
        )}
      </div>
    </div>
  );
});
