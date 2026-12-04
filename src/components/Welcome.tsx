import type { AutosaveDraft } from '../lib/autosave';
import type { LibraryMeta } from '../lib/library';

/**
 * Launch screen: what you can do right now, the autosaved but unsaved work,
 * and every project saved on this computer. Shown at startup and from
 * File → Welcome / My projects.
 */

function when(ts: number): string {
  const date = new Date(ts);
  const today = new Date();
  const sameDay = date.toDateString() === today.toDateString();
  const time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return sameDay ? `today ${time}` : `${date.toLocaleDateString()} ${time}`;
}

export function Welcome({
  library,
  draft,
  current,
  onNew,
  onOpenFile,
  onOpenEntry,
  onDeleteEntry,
  onRestoreDraft,
  onDiscardDraft,
  onImportAudio,
  onImportVideo,
  onImportLyrics,
  onYouTube,
  onClose,
}: {
  library: LibraryMeta[];
  draft: AutosaveDraft | null;
  current: { title: string; lines: number; audioName: string; saved: boolean };
  onNew: () => void;
  onOpenFile: () => void;
  onOpenEntry: (id: string) => void;
  onDeleteEntry: (id: string) => void;
  onRestoreDraft: () => void;
  onDiscardDraft: () => void;
  onImportAudio: () => void;
  onImportVideo: () => void;
  onImportLyrics: () => void;
  onYouTube: () => void;
  onClose: () => void;
}) {
  const hasWork = current.lines > 0 || !!current.audioName;

  return (
    <div className="welcome">
      <section className="welcome-hero">
        <div className="welcome-brand">
          <span className="dot" />
          <div>
            <h1>Karaoke Studio</h1>
            <p>Make synced karaoke lyrics from any song — on this computer, offline.</p>
          </div>
        </div>

        <div className="welcome-actions">
          <button className="hero-action primary" onClick={onNew}>
            <span className="hero-icon">＋</span>
            <span>
              <b>New project</b>
              <small>Start from an empty timeline</small>
            </span>
          </button>
          <button className="hero-action" onClick={onYouTube}>
            <span className="hero-icon">▶</span>
            <span>
              <b>Browse YouTube</b>
              <small>Search, preview and download audio or video</small>
            </span>
          </button>
          <button className="hero-action" onClick={onImportAudio}>
            <span className="hero-icon">♫</span>
            <span>
              <b>Import audio</b>
              <small>MP3, WAV, M4A, FLAC, OGG…</small>
            </span>
          </button>
          <button className="hero-action" onClick={onImportVideo}>
            <span className="hero-icon">▣</span>
            <span>
              <b>Import video</b>
              <small>Use a clip as the background</small>
            </span>
          </button>
          <button className="hero-action" onClick={onImportLyrics}>
            <span className="hero-icon">≡</span>
            <span>
              <b>Import lyrics / MIDI</b>
              <small>SRT, LRC, KRC, TTML, KAS, MID, KAR, TXT</small>
            </span>
          </button>
          <button className="hero-action" onClick={onOpenFile}>
            <span className="hero-icon">▤</span>
            <span>
              <b>Open project file</b>
              <small>A .karaoke.json saved anywhere</small>
            </span>
          </button>
        </div>

        <div className="welcome-foot">
          Nothing is uploaded: audio, video and lyrics stay on this machine. In the desktop app, YouTube
          downloads are saved to your Downloads folder.
        </div>
      </section>

      <section className="welcome-projects">
        <div className="welcome-projects-head">
          <span>Projects</span>
          <span className="count">{library.length + (draft ? 1 : 0)}</span>
        </div>

        <div className="project-list">
          {draft && (
            <div className="project-card draft">
              <div className="project-card-text">
                <b>{draft.project.title || 'Untitled'}</b>
                <small>
                  Unsaved autosaved work · {draft.project.lines.length} line
                  {draft.project.lines.length === 1 ? '' : 's'}
                  {draft.audio ? ` · ${draft.audio.name}` : ''} · {when(draft.savedAt)}
                </small>
              </div>
              <div className="project-card-actions">
                <button onClick={onDiscardDraft}>Discard</button>
                <button className="primary" onClick={onRestoreDraft}>
                  Restore
                </button>
              </div>
            </div>
          )}

          {hasWork && (
            <div className="project-card current">
              <div className="project-card-text">
                <b>{current.title || 'Untitled'}</b>
                <small>
                  In this window · {current.lines} line{current.lines === 1 ? '' : 's'}
                  {current.audioName ? ` · ${current.audioName}` : ''} ·{' '}
                  {current.saved ? 'saved' : 'not saved yet'}
                </small>
              </div>
              <div className="project-card-actions">
                <button onClick={onClose}>Continue editing</button>
              </div>
            </div>
          )}

          {library.map((entry) => (
            <div className="project-card" key={entry.id}>
              <div className="project-card-text">
                <b>{entry.title || 'Untitled'}</b>
                <small>
                  {entry.lines} line{entry.lines === 1 ? '' : 's'}
                  {entry.audioName ? ` · ${entry.audioName}` : ' · no audio'}
                  {entry.backgroundName ? ` · ${entry.backgroundName}` : ''} · saved {when(entry.savedAt)}
                </small>
              </div>
              <div className="project-card-actions">
                <button
                  className="ghost danger"
                  title="Delete this saved project"
                  onClick={() => {
                    if (window.confirm(`Delete “${entry.title || 'Untitled'}” from this computer?`)) {
                      onDeleteEntry(entry.id);
                    }
                  }}
                >
                  ✕
                </button>
                <button className="primary" onClick={() => onOpenEntry(entry.id)}>
                  Open
                </button>
              </div>
            </div>
          ))}

          {!draft && !hasWork && library.length === 0 && (
            <div className="project-empty">
              <b>No saved projects yet</b>
              Save a project with <kbd>Ctrl</kbd>+<kbd>S</kbd> and it appears here, ready to reopen with
              its audio and background.
            </div>
          )}
        </div>

        <div className="welcome-projects-foot">
          Projects are stored on this computer. Saved projects keep their audio and background embedded, so
          they reopen fully offline.
        </div>
      </section>
    </div>
  );
}
