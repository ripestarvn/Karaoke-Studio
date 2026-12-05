import { useCallback, useEffect, useRef, useState } from 'react';
import {
  base64ToFile,
  formatDuration,
  formatViews,
  ytdlpBridge,
  type YtDone,
  type YtEntry,
  type YtProbe,
} from '../lib/ytdlp';

const AUDIO_FORMATS = ['mp3', 'm4a', 'wav', 'ogg', 'opus', 'flac'];
const VIDEO_FORMATS = ['mp4', 'mkv', 'webm'];
const QUALITIES: [string, number][] = [
  ['Highest', 2160],
  ['2160p (4K)', 2160],
  ['1440p', 1440],
  ['1080p', 1080],
  ['720p', 720],
  ['480p', 480],
  ['360p', 360],
];

/**
 * YouTube browser for the desktop build: search or paste a link, preview the
 * video, then download it as audio (for the karaoke track) or video (as the
 * background) with yt-dlp, and load it straight into the current project.
 */
export function YouTubeDialog({
  onClose,
  onUseAudio,
  onUseVideo,
}: {
  onClose: () => void;
  onUseAudio: (file: File) => void;
  onUseVideo: (file: File) => void;
}) {
  const bridge = ytdlpBridge();
  const [probe, setProbe] = useState<YtProbe | null>(null);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<YtEntry[]>([]);
  const [selected, setSelected] = useState<YtEntry | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [mode, setMode] = useState<'audio' | 'video'>('audio');
  const [audioFormat, setAudioFormat] = useState('mp3');
  const [videoFormat, setVideoFormat] = useState('mp4');
  const [quality, setQuality] = useState(1080);
  const [job, setJob] = useState<{ id: string; percent: number; status: string } | null>(null);
  const [done, setDone] = useState<YtDone | null>(null);
  const [using, setUsing] = useState(false);
  const [embedOrigin, setEmbedOrigin] = useState('');
  const jobRef = useRef<string>('');
  const searchInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    searchInput.current?.focus();
    if (!bridge) return;
    void bridge.probe().then(setProbe);
    void bridge.embedOrigin().then((result) => {
      if (result.ok && result.origin) setEmbedOrigin(result.origin);
    });
    const offProgress = bridge.onProgress((payload) => {
      if (payload.jobId !== jobRef.current) return;
      setJob({ id: payload.jobId, percent: payload.percent, status: payload.status });
    });
    const offDone = bridge.onDone((payload) => {
      if (payload.jobId !== jobRef.current) return;
      jobRef.current = '';
      setJob(null);
      setDone(payload);
      if (!payload.ok) setError(payload.error || 'Download failed.');
    });
    return () => {
      offProgress();
      offDone();
    };
  }, [bridge]);

  const search = useCallback(async () => {
    const text = query.trim();
    if (!text || !bridge) return;
    setSearching(true);
    setError('');
    setItems([]);
    setSelected(null);
    setDone(null);
    try {
      const result = await bridge.search({ query: text, count: 15 });
      if (!result.ok || !result.items) setError(result.error || 'No results.');
      else {
        setItems(result.items);
        setSelected(result.items[0]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Search failed.');
    } finally {
      setSearching(false);
    }
  }, [bridge, query]);

  const startDownload = useCallback(async () => {
    if (!bridge || !selected || job) return;
    setError('');
    setDone(null);
    const format = mode === 'audio' ? audioFormat : videoFormat;
    try {
      const result = await bridge.download({
        url: `https://www.youtube.com/watch?v=${selected.id}`,
        mode,
        format,
        height: quality,
      });
      if (!result.ok || !result.jobId) {
        setError(result.error || 'Could not start the download.');
        return;
      }
      jobRef.current = result.jobId;
      setJob({ id: result.jobId, percent: 0, status: 'Starting…' });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the download.');
    }
  }, [bridge, selected, job, mode, audioFormat, videoFormat, quality]);

  const cancelDownload = useCallback(() => {
    if (bridge && job) void bridge.cancel(job.id);
  }, [bridge, job]);

  const loadIntoProject = useCallback(
    async (kind: 'audio' | 'video') => {
      if (!bridge || !done?.path) return;
      setUsing(true);
      setError('');
      try {
        const result = await bridge.readFile(done.path);
        if (!result.ok || !result.data || !result.name) {
          setError(result.error || 'Could not read the downloaded file.');
          return;
        }
        const file = base64ToFile(result.data, result.name, result.mime || 'application/octet-stream');
        if (kind === 'audio') onUseAudio(file);
        else onUseVideo(file);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Could not read the downloaded file.');
      } finally {
        setUsing(false);
      }
    },
    [bridge, done, onUseAudio, onUseVideo],
  );

  const isAudio = mode === 'audio';

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog yt-dialog">
        <h2>Browse YouTube</h2>

        <div className="yt-body">
          <div className="yt-search">
            <input
              ref={searchInput}
              value={query}
              placeholder="Search YouTube, or paste a video / playlist link…"
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void search();
              }}
            />
            <button className="primary" disabled={searching || !bridge} onClick={() => void search()}>
              {searching ? 'Searching…' : 'Search'}
            </button>
          </div>

          {!bridge && (
            <div className="yt-note">
              Browsing YouTube works in the desktop app, where it can download with yt-dlp. In the browser
              build, use <b>Import audio</b> / <b>Import video</b> with a file you already have.
            </div>
          )}

          {bridge && probe && !probe.available && (
            <div className="yt-note warn">
              <div>
                yt-dlp was not found on this computer. Install it with{' '}
                <code>pip install -U yt-dlp</code> (or download yt-dlp.exe), then pick it here.
              </div>
              <button
                onClick={async () => {
                  const result = await bridge.choose();
                  if (result.ok) setProbe(await bridge.probe());
                }}
              >
                Choose yt-dlp.exe…
              </button>
            </div>
          )}

          <div className="yt-grid">
            <div className="yt-results">
              {items.map((entry) => (
                <button
                  key={entry.id}
                  className={`yt-row ${selected?.id === entry.id ? 'on' : ''}`}
                  onClick={() => {
                    setSelected(entry);
                    setDone(null);
                  }}
                  onDoubleClick={() => {
                    setSelected(entry);
                    void startDownload();
                  }}
                >
                  <img src={entry.thumbnail} alt="" loading="lazy" />
                  <span className="yt-row-text">
                    <b>{entry.title}</b>
                    <small>
                      {entry.channel}
                      {entry.duration ? ` · ${formatDuration(entry.duration)}` : ''}
                      {entry.views ? ` · ${formatViews(entry.views)}` : ''}
                    </small>
                  </span>
                </button>
              ))}
              {!items.length && !searching && (
                <div className="yt-empty">
                  Search for a song, or paste a link. Double-click a result to download with the current
                  settings.
                </div>
              )}
            </div>

            <div className="yt-side">
              {selected ? (
                <>
                  <div className="yt-player">
                    <iframe
                      key={selected.id}
                      title={selected.title}
                      src={
                        embedOrigin
                          ? `${embedOrigin}/youtube/${selected.id}`
                          : `https://www.youtube.com/embed/${selected.id}?rel=0`
                      }
                      allow="accelerometer; autoplay; encrypted-media; picture-in-picture"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                  </div>
                  <div className="yt-title">{selected.title}</div>
                  <div className="yt-meta">
                    {selected.channel}
                    {selected.duration ? ` · ${formatDuration(selected.duration)}` : ''}
                  </div>

                  <div className="yt-options">
                    <label className="chk">
                      <input
                        type="radio"
                        name="yt-mode"
                        checked={isAudio}
                        onChange={() => setMode('audio')}
                      />
                      Audio (karaoke track)
                    </label>
                    <label className="chk">
                      <input
                        type="radio"
                        name="yt-mode"
                        checked={!isAudio}
                        onChange={() => setMode('video')}
                      />
                      Video (background)
                    </label>
                    <label className="yt-field">
                      <span>Format</span>
                      <select
                        value={isAudio ? audioFormat : videoFormat}
                        onChange={(e) =>
                          isAudio ? setAudioFormat(e.target.value) : setVideoFormat(e.target.value)
                        }
                      >
                        {(isAudio ? AUDIO_FORMATS : VIDEO_FORMATS).map((f) => (
                          <option key={f} value={f}>
                            {f.toUpperCase()}
                          </option>
                        ))}
                      </select>
                    </label>
                    {!isAudio && (
                      <label className="yt-field">
                        <span>Quality</span>
                        <select value={quality} onChange={(e) => setQuality(Number(e.target.value))}>
                          {QUALITIES.map(([label, value]) => (
                            <option key={label} value={value}>
                              {label}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>

                  {job ? (
                    <div className="yt-download">
                      <div className="progress">
                        <div style={{ width: `${Math.max(0, Math.min(100, job.percent))}%` }} />
                      </div>
                      <div className="yt-download-line">
                        <span className="muted">
                          {job.status} {job.percent >= 0 ? `${job.percent}%` : ''}
                        </span>
                        <button onClick={cancelDownload}>Cancel</button>
                      </div>
                    </div>
                  ) : (
                    <button className="primary yt-dl" onClick={() => void startDownload()}>
                      ⬇ Download {isAudio ? audioFormat.toUpperCase() : `${videoFormat.toUpperCase()} · ${quality}p`}
                    </button>
                  )}

                  {done?.ok && (
                    <div className="yt-done">
                      <div className="yt-saved">
                        Saved to Downloads: <b>{done.name}</b>
                      </div>
                      <div className="row">
                        <button disabled={using} onClick={() => void loadIntoProject('audio')}>
                          {using ? 'Loading…' : 'Use as audio'}
                        </button>
                        <button disabled={using} onClick={() => void loadIntoProject('video')}>
                          {using ? 'Loading…' : 'Use as background video'}
                        </button>
                        <button className="ghost" onClick={() => done.path && void bridge?.reveal(done.path)}>
                          Open folder
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="yt-empty side">Pick a result to preview and download it.</div>
              )}
            </div>
          </div>

          {error && <div className="yt-error">{error}</div>}
        </div>

        <div className="foot">
          <button onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
}
