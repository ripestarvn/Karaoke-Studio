import { memo, useEffect, useState } from 'react';
import { rowOf, type Line } from '../types';
import { formatTime, parseTime } from '../lib/utils';

function TimeField({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const [text, setText] = useState(formatTime(value));
  useEffect(() => setText(formatTime(value)), [value]);
  return (
    <input
      className="time"
      value={text}
      spellCheck={false}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        const v = parseTime(text);
        if (v == null) setText(formatTime(value));
        else onChange(v);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(formatTime(value));
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

interface Props {
  lines: Line[];
  selectedId: string | null;
  activeId: string | null;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<Line>) => void;
  onRemove: (id: string) => void;
  onAdd: () => void;
  onPaste: () => void;
  onSeekTo: (t: number) => void;
  onGenerateWords: () => void;
  onToggleRow: (id: string) => void;
}

export const LyricList = memo(function LyricList(props: Props) {
  const { lines, selectedId, activeId } = props;
  return (
    <div className="panel left">
      <div className="panel-head">
        <span>Lyrics ({lines.length})</span>
        <div className="actions">
          <button className="ghost" title="Add line at playhead" onClick={props.onAdd}>
            +
          </button>
          <button
            className="ghost"
            title="Delete selected line"
            disabled={!selectedId}
            onClick={() => selectedId && props.onRemove(selectedId)}
          >
            −
          </button>
          <button className="ghost" onClick={props.onPaste} title="Paste lyrics from text">
            Paste
          </button>
        </div>
      </div>
      <div className="list-head">
        <span>#</span>
        <span>Row</span>
        <span>Start</span>
        <span>End</span>
        <span>Text</span>
      </div>
      <div className="lyric-rows">
        {lines.length === 0 && (
          <div className="empty-hint">
            No lyrics yet.
            <br />
            <br />
            • <b>Paste</b> a lyric sheet, or use <b>File → Import Lyrics</b> for SRT / LRC / TTML.
            <br />• Add a line with <b>+</b>, then place the playhead and press <kbd>Enter</kbd> in
            Tap&nbsp;Sync mode to time each line.
            <br />• Use <b>Syllables</b> to give every word its own karaoke time.
          </div>
        )}
        {lines.map((line, index) => (
          <div
            key={line.id}
            className={`lyric-row ${props.selectedId === line.id ? 'selected' : ''} ${
              activeId === line.id ? 'active' : ''
            }`}
            onMouseDown={() => props.onSelect(line.id)}
            onDoubleClick={() => props.onSeekTo(line.start)}
            title="Double-click to move the playhead here"
          >
            <span className="idx">{index + 1}</span>
            <button
              className={`row-badge r${rowOf(line)}`}
              title={`Lyric row ${rowOf(line) + 1} — click to move this line to row ${rowOf(line) === 0 ? 2 : 1}`}
              onClick={(e) => {
                e.stopPropagation();
                props.onToggleRow(line.id);
              }}
            >
              {rowOf(line) + 1}
            </button>
            <TimeField value={line.start} onChange={(v) => props.onUpdate(line.id, { start: v })} />
            <TimeField value={line.end} onChange={(v) => props.onUpdate(line.id, { end: v })} />
            <input
              value={line.text}
              spellCheck={false}
              onChange={(e) => props.onUpdate(line.id, { text: e.target.value })}
              onFocus={() => props.onSelect(line.id)}
              placeholder="lyric text"
            />
          </div>
        ))}
      </div>
    </div>
  );
});
