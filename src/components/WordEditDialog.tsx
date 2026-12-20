import { useEffect, useRef, useState } from 'react';

interface Props {
  /** Full lyric line, shown so the user sees the context. */
  lineText: string;
  value: string;
  onSave: (text: string) => void;
  onClose: () => void;
}

/** Edit the text of one syllable cell picked in the timeline. */
export function WordEditDialog({ lineText, value, onSave, onClose }: Props) {
  const [text, setText] = useState(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const save = () => {
    const next = text.trim();
    if (!next) return;
    onSave(next);
  };

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" style={{ width: 420 }}>
        <h2>Edit syllable</h2>
        <div className="body">
          <div className="muted">Line: {lineText || '…'}</div>
          <div className="field">
            <label>Text</label>
            <div className="ctl">
              <input
                ref={inputRef}
                value={text}
                spellCheck={false}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') save();
                  if (e.key === 'Escape') onClose();
                }}
              />
            </div>
          </div>
          <div className="muted">
            Save changes this syllable in the timeline and in the lyric line on the left. Cancel keeps
            the old text.
          </div>
        </div>
        <div className="foot">
          <button onClick={onClose}>Cancel</button>
          <button className="primary" onClick={save} disabled={!text.trim()}>
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
