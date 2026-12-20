import { useRef, useState } from 'react';
import { makeSongInfo, STRUCTURE_TAGS, structureSummary, tagUrl } from '../lib/songInfo';
import { uid } from '../lib/utils';
import type { SongInfo, StructurePart } from '../types';

interface Props {
  projectTitle: string;
  info?: SongInfo;
  duration: number;
  onSave: (info: SongInfo) => void;
  onClose: () => void;
}

/** Edit the song info card and the structure track that goes with it. */
export function SongInfoDialog({ projectTitle, info, duration, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<SongInfo>(() =>
    info
      ? { ...info, parts: info.parts.map((p) => ({ ...p })) }
      : makeSongInfo(projectTitle),
  );
  const coverInput = useRef<HTMLInputElement>(null);

  const patch = (p: Partial<SongInfo>) => setDraft((d) => ({ ...d, ...p }));

  const updatePart = (id: string, p: Partial<StructurePart>) =>
    setDraft((d) => ({ ...d, parts: d.parts.map((part) => (part.id === id ? { ...part, ...p } : part)) }));

  const addPart = () =>
    setDraft((d) => {
      const last = d.parts[d.parts.length - 1];
      const at = last ? STRUCTURE_TAGS.findIndex((t) => t.key === last.tag) : -1;
      const tag = STRUCTURE_TAGS[(at + 1) % STRUCTURE_TAGS.length].key;
      const start = last ? last.end : 0;
      const end = duration > start ? Math.min(duration, start + 10) : start + 10;
      return {
        ...d,
        parts: [...d.parts, { id: uid(), tag, start, end: Math.max(start + 0.1, end) }],
      };
    });

  const removePart = (id: string) =>
    setDraft((d) => ({ ...d, parts: d.parts.filter((p) => p.id !== id) }));

  const movePart = (index: number, delta: number) =>
    setDraft((d) => {
      const target = index + delta;
      if (target < 0 || target >= d.parts.length) return d;
      const parts = [...d.parts];
      [parts[index], parts[target]] = [parts[target], parts[index]];
      return { ...d, parts };
    });

  const onCoverChosen = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => patch({ cover: String(reader.result) });
    reader.readAsDataURL(file);
  };

  const save = () => {
    const from = Math.max(0, Number.isFinite(draft.from) ? draft.from : 0);
    const to = Math.max(from + 0.1, Number.isFinite(draft.to) ? draft.to : from + 5);
    onSave({
      ...draft,
      title: draft.title.trim(),
      artist: draft.artist.trim(),
      producer: draft.producer.trim(),
      language: draft.language.trim(),
      from,
      to,
      parts: draft.parts.map((p) => {
        const start = Math.max(0, Number.isFinite(p.start) ? p.start : 0);
        const end = Math.max(start + 0.1, Number.isFinite(p.end) ? p.end : start + 1);
        return { ...p, start, end };
      }),
    });
  };

  const num = (value: number) => (Number.isFinite(value) ? value : 0);

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog songinfo-dialog" style={{ width: 780 }}>
        <h2>Song info &amp; structure</h2>
        <div className="body">
          <label className="chk">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
            />
            Show the song info card at the start of the video
          </label>

          <div className="field">
            <label>Title</label>
            <div className="ctl">
              <input value={draft.title} spellCheck={false} onChange={(e) => patch({ title: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>Artist</label>
            <div className="ctl">
              <input value={draft.artist} spellCheck={false} onChange={(e) => patch({ artist: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label>Producer</label>
            <div className="ctl">
              <input
                value={draft.producer}
                spellCheck={false}
                onChange={(e) => patch({ producer: e.target.value })}
              />
            </div>
          </div>
          <div className="field">
            <label>Language</label>
            <div className="ctl">
              <input
                value={draft.language}
                spellCheck={false}
                placeholder="Japanese"
                onChange={(e) => patch({ language: e.target.value })}
              />
            </div>
          </div>
          <div className="field">
            <label>Cover art</label>
            <div className="ctl songinfo-cover">
              {draft.cover ? (
                <img src={draft.cover} alt="cover" />
              ) : (
                <span className="cover-empty">No cover</span>
              )}
              <button type="button" className="mini" onClick={() => coverInput.current?.click()}>
                Choose image…
              </button>
              {draft.cover && (
                <button type="button" className="mini" onClick={() => patch({ cover: '' })}>
                  Remove
                </button>
              )}
            </div>
          </div>
          <div className="row">
            <div className="field">
              <label>Card from</label>
              <div className="ctl">
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={num(draft.from)}
                  onChange={(e) => patch({ from: Number(e.target.value) })}
                />
                <span className="unit">s</span>
              </div>
            </div>
            <div className="field">
              <label>to</label>
              <div className="ctl">
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={num(draft.to)}
                  onChange={(e) => patch({ to: Number(e.target.value) })}
                />
                <span className="unit">s</span>
              </div>
            </div>
          </div>
          <div className="muted">
            The card fades in at its start time and out at its end time. The Structure line on the
            card is built from the parts below.
          </div>

          <div className="row-group">
            <div className="row-group-title">Structure (bottom-left tag)</div>
            <div className="muted">
              Each part shows its tag image in the bottom-left corner of the video while it plays.
              Current text: <b>Structure: {structureSummary(draft)}</b>
            </div>
            <div className="struct-list">
              {draft.parts.map((part, i) => (
                <div className="struct-row" key={part.id}>
                  <img className="struct-thumb" src={tagUrl(part.tag)} alt="" />
                  <select value={part.tag} onChange={(e) => updatePart(part.id, { tag: e.target.value })}>
                    {STRUCTURE_TAGS.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                    {!STRUCTURE_TAGS.some((t) => t.key === part.tag) && (
                      <option value={part.tag}>{part.tag}</option>
                    )}
                  </select>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    title="Start (seconds)"
                    value={num(part.start)}
                    onChange={(e) => updatePart(part.id, { start: Number(e.target.value) })}
                  />
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    title="End (seconds)"
                    value={num(part.end)}
                    onChange={(e) => updatePart(part.id, { end: Number(e.target.value) })}
                  />
                  <button
                    type="button"
                    className="mini"
                    title="Move up"
                    disabled={i === 0}
                    onClick={() => movePart(i, -1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="mini"
                    title="Move down"
                    disabled={i === draft.parts.length - 1}
                    onClick={() => movePart(i, 1)}
                  >
                    ↓
                  </button>
                  <button type="button" className="mini" title="Remove" onClick={() => removePart(part.id)}>
                    ✕
                  </button>
                </div>
              ))}
              {draft.parts.length === 0 && (
                <div className="muted">No parts yet — the card shows “Structure: Not yet determined”.</div>
              )}
            </div>
            <div className="row">
              <button type="button" className="mini" onClick={addPart}>
                + Add part
              </button>
              <span className="muted">Start / end in seconds</span>
            </div>
          </div>

          <input
            ref={coverInput}
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onCoverChosen(f);
              e.target.value = '';
            }}
          />
        </div>
        <div className="foot">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
