import { useEffect, useState, type ReactNode } from 'react';
import { fontBridgeAvailable, loadInstalledFonts } from '../lib/fonts';
import { setLang, useLang } from '../lib/i18n';
import type { AppSettings } from '../lib/settings';
import { midiViewOf, type MidiView, type Project } from '../types';

interface Props {
  project: Project;
  settings: AppSettings;
  onSettings: (patch: Partial<AppSettings>) => void;
  onChooseSoundfont: () => void;
  onUseWindowsSoundfont: () => void;
  soundfontName: string;
  soundfontAvailable: boolean;
  onClose: () => void;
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

function Setting({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <label>{label}</label>
      <div className="ctl">{children}</div>
    </div>
  );
}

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

/** One place for language, fonts, colours, lyric timing and MIDI options. */
export function SettingsDialog({
  project,
  settings,
  onSettings,
  onChooseSoundfont,
  onUseWindowsSoundfont,
  soundfontName,
  soundfontAvailable,
  onClose,
}: Props) {
  const lang = useLang();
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

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog settings-dialog" style={{ width: 620 }}>
        <h2>Settings</h2>
        <div className="body settings-body">
          <details className="group" open>
            <summary>General</summary>
            <Setting label="Language">
              <select
                value={lang}
                onChange={(e) => setLang(e.target.value === 'vi' ? 'vi' : 'en')}
              >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
              </select>
            </Setting>
          </details>

          <details className="group" open>
            <summary>Lyrics</summary>
            <Setting label="Show before the line">
              <Num
                value={settings.lineLeadIn}
                min={0}
                max={15}
                step={0.5}
                onChange={(v) => onSettings({ lineLeadIn: Math.max(0, Math.min(15, v)) })}
              />
              <span className="unit">s</span>
            </Setting>
            <Setting label="Keep after the line">
              <Num
                value={settings.holdTime}
                min={0}
                max={8}
                step={0.1}
                onChange={(v) => onSettings({ holdTime: Math.max(0, Math.min(8, v)) })}
              />
              <span className="unit">s</span>
            </Setting>
            <div className="muted">
              A line appears this many seconds early so the singer can read it. After the last word it
              stays for the hold time, or shorter when the next line on that row starts sooner.
            </div>
            <Setting label="Fade">
              <label className="chk">
                <input
                  type="checkbox"
                  checked={settings.fadeEnabled}
                  onChange={(e) => onSettings({ fadeEnabled: e.target.checked })}
                />
                fade in / fade out
              </label>
            </Setting>
            <Setting label="Fade in">
              <Num
                value={settings.fadeIn}
                min={0}
                max={4000}
                step={50}
                onChange={(v) => onSettings({ fadeIn: Math.max(0, Math.min(4000, v)) })}
              />
              <span className="unit">ms</span>
            </Setting>
            <Setting label="Fade out">
              <Num
                value={settings.fadeOut}
                min={0}
                max={4000}
                step={50}
                onChange={(v) => onSettings({ fadeOut: Math.max(0, Math.min(4000, v)) })}
              />
              <span className="unit">ms</span>
            </Setting>
          </details>

          <details className="group" open>
            <summary>Look</summary>
            <Setting label="Default font">
              <input
                list="settings-font-list"
                value={settings.defaultFont}
                onChange={(e) => onSettings({ defaultFont: e.target.value })}
              />
              <datalist id="settings-font-list">
                {fontChoices.map((f) => (
                  <option key={f} value={f} />
                ))}
              </datalist>
            </Setting>
            <div className="muted">
              {systemFonts.length
                ? `${systemFonts.length} fonts installed on this computer are in the list.`
                : 'Type any font name, or pick one installed on this computer.'}
            </div>
            <Setting label="Background colour">
              <input
                type="color"
                value={settings.bgColor}
                onChange={(e) => onSettings({ bgColor: e.target.value })}
              />
              <span className="unit">{settings.bgColor}</span>
            </Setting>
            <div className="muted">Used when the project has no background picture or video.</div>
          </details>

          <details className="group" open={!!project.midi}>
            <summary>MIDI</summary>
            <Setting label="Soundfont">
              <span className="unit">{soundfontAvailable ? soundfontName || 'Windows gm.dls' : 'desktop only'}</span>
            </Setting>
            {soundfontAvailable && (
              <div className="row">
                <button type="button" className="mini" onClick={onChooseSoundfont}>
                  Choose .sf2 / .dls…
                </button>
                <button type="button" className="mini" onClick={onUseWindowsSoundfont}>
                  Use Windows gm.dls
                </button>
              </div>
            )}
            <div className="muted">A chosen soundfont is kept for this computer and used for every MIDI render.</div>
            <Setting label="MIDI visualizer">
              <select
                value={midiViewOf(project.style)}
                onChange={(e) => onSettings({ midiView: e.target.value as MidiView })}
              >
                <option value="off">off</option>
                <option value="channels">channel card</option>
                <option value="pianoRoll">piano roll</option>
              </select>
            </Setting>
            <Setting label="Note guide">
              <label className="chk">
                <input
                  type="checkbox"
                  checked={project.style.showNoteHighway}
                  onChange={(e) => onSettings({ showNoteHighway: e.target.checked })}
                />
                show the pitch guide of the vocal channel
              </label>
            </Setting>
            <div className="muted">
              The pitch guide and the piano roll go into the video; the channel card stays a preview
              control unless the project asks for it. Position, size, colour and opacity are in the
              Effects tab.
            </div>
            <div className="muted">
              In the preview, click a channel row on the card to mute or unmute that channel. Rows show
              the instrument name from the MIDI program, not the track name.
            </div>
          </details>
        </div>
        <div className="foot">
          <button className="primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
