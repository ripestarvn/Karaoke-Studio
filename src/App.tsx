import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { MenuBar, type MenuDef } from './components/MenuBar';
import { Preview } from './components/Preview';
import { Transport } from './components/Transport';
import { LyricList } from './components/LyricList';
import { Inspector } from './components/Inspector';
import { Timeline } from './components/Timeline';
import { AudioEngine } from './lib/audioEngine';
import {
  cloneRows,
  createProject,
  DEFAULT_STYLE,
  rowOf,
  type BackgroundMedia,
  type Line,
  type Project,
  type SongInfo,
  type Style,
} from './types';
import { alignWords, distributeWords, parseLyricsFile, parsePlainText } from './lib/parsers';
import {
  channelInstrument,
  decodeTextBytes,
  instrumentName,
  midiLyricsToLines,
  parseMidi,
  type ParsedMidi,
} from './lib/midi';
import { renderMidiAudioFile, soundfontBridgeAvailable } from './lib/midiAudio';
import { chooseSoundfont, resetSoundfont, soundfontInfo } from './lib/dls';
import { toASS, toKRC, toLRC, toSRT, toSRTStyled, toTTML } from './lib/exporters';
import { decodeKasBytes, encodeKasText, parseKAS, toKAS } from './lib/kas';
import { canvasToPng, recordVideo } from './lib/videoExport';
import { ffmpegRenderAvailable, renderVideoFfmpeg } from './lib/ffmpegExport';
import {
  clearDraft,
  loadDraft,
  revealSaveFolder,
  saveDraft,
  saveFilesAvailable,
  saveProjectCopy,
  type AutosaveDraft,
} from './lib/autosave';
import { applyLanguage, setLang, t, useLang } from './lib/i18n';
import { Welcome } from './components/Welcome';
import { YouTubeDialog } from './components/YouTubeDialog';
import { StemDialog } from './components/StemDialog';
import { SettingsDialog } from './components/SettingsDialog';
import { SongInfoDialog } from './components/SongInfoDialog';
import { ExportVideoDialog, type ExportChoice } from './components/ExportVideoDialog';
import { WordEditDialog } from './components/WordEditDialog';
import { loadSettings, saveSettings, settingsToStyle, type AppSettings } from './lib/settings';
import {
  deleteProject as deleteLibraryProject,
  listProjects,
  loadProject as loadLibraryProject,
  saveProjectToLibrary,
  type LibraryMeta,
} from './lib/library';
import {
  arrangeRows,
  assignLyricRows,
  baseName,
  downloadBlob,
  downloadText,
  formatTime,
  safeName,
  uid,
  clamp,
} from './lib/utils';

/* --------------------------------------------------------------- helpers */

/** How often the project is copied into crash-safe storage. */
const AUTOSAVE_INTERVAL_MS = 15000;
/** Quiet period after an edit before the draft is written, so typing is not expensive. */
const AUTOSAVE_DEBOUNCE_MS = 2500;

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

async function dataUrlToFile(dataUrl: string, name: string): Promise<File> {
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  return new File([blob], name, { type: blob.type });
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Cannot decode image'));
    img.src = url;
  });
}

function loadVideo(url: string): Promise<HTMLVideoElement> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = url;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.onloadeddata = () => resolve(video);
    video.onerror = () => reject(new Error('Cannot decode video'));
  });
}

/**
 * Keep the background video locked to the WebAudio clock. The video element is
 * played continuously (seeking every frame is what made the picture stutter);
 * small drift is absorbed with a playback-rate nudge instead of a visible jump.
 */
function syncVideoClock(video: HTMLVideoElement | null | undefined, time: number, playing: boolean): void {
  if (!video) return;
  const dur = video.duration;
  if (!Number.isFinite(dur) || dur <= 0) return;
  const target = ((time % dur) + dur) % dur;

  if (!playing) {
    if (!video.paused) video.pause();
    video.playbackRate = 1;
    if (Math.abs(video.currentTime - target) > 0.05) video.currentTime = target;
    return;
  }

  if (video.paused) void video.play().catch(() => undefined);
  // Compare on the looping circle so a wrap-around does not look like drift.
  let drift = video.currentTime - target;
  if (drift > dur / 2) drift -= dur;
  if (drift < -dur / 2) drift += dur;

  if (Math.abs(drift) > 0.4) {
    video.currentTime = target;
    video.playbackRate = 1;
  } else {
    video.playbackRate = Math.min(1.1, Math.max(0.9, 1 - drift * 0.7));
  }
}

function Dialog({
  title,
  children,
  footer,
  onClose,
  width,
}: {
  title: string;
  children: ReactNode;
  footer: ReactNode;
  onClose: () => void;
  width?: number;
}) {
  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="dialog" style={width ? { width } : undefined}>
        <h2>{title}</h2>
        <div className="body">{children}</div>
        <div className="foot">{footer}</div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- app */

export default function App() {
  const lang = useLang();
  /** Preferences that outlive one project: fonts, timing, MIDI overlays. */
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [project, setProject] = useState<Project>(() => {
    const base = createProject();
    return { ...base, style: { ...base.style, ...settingsToStyle(loadSettings()) } };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [background, setBackground] = useState<BackgroundMedia>({ kind: 'none', name: '' });
  const [audioName, setAudioName] = useState('');
  const [now, setNow] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [volume, setVolume] = useState(0.9);
  const [tapMode, setTapMode] = useState<'off' | 'line' | 'word'>('off');
  const [toast, setToast] = useState('');
  const [busyLabel, setBusyLabel] = useState('');
  const [pasteOpen, setPasteOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [pasteSpread, setPasteSpread] = useState(true);
  const [pasteAppend, setPasteAppend] = useState(false);
  const [exportStage, setExportStage] = useState<'closed' | 'options' | 'progress'>('closed');
  const [exportProgress, setExportProgress] = useState(0);
  /** The running render uses ffmpeg (desktop) instead of real-time recording. */
  const [ffmpegRender, setFfmpegRender] = useState(false);
  /** A draft on disk waiting for the user to restore or discard it. */
  const [draft, setDraft] = useState<AutosaveDraft | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  /** Launch screen: quick actions plus every project saved on this computer. */
  const [welcome, setWelcome] = useState(true);
  /** Phone layout: one panel at a time, picked from the bottom tabs. */
  const [pane, setPane] = useState<'lyrics' | 'preview' | 'style' | 'timeline'>('preview');
  const [library, setLibrary] = useState<LibraryMeta[]>([]);
  /** Library entry being edited; empty means this project was never saved. */
  const [docId, setDocId] = useState('');
  const [ytOpen, setYtOpen] = useState(false);
  /** Vocal / instrumental separation dialog. */
  const [stemOpen, setStemOpen] = useState(false);
  /** One dialog for language, fonts, colours, lyric timing and MIDI options. */
  const [settingsOpen, setSettingsOpen] = useState(false);
  /** Song info card and structure editor. */
  const [songInfoOpen, setSongInfoOpen] = useState(false);
  /** Syllable cell picked in the timeline for text editing. */
  const [wordEdit, setWordEdit] = useState<{ lineId: string; wordIndex: number } | null>(null);
  /** Name of the active MIDI soundfont (a chosen .sf2/.dls, or Windows gm.dls). */
  const [soundfontName, setSoundfontName] = useState('');
  /** A parsed .mid / .kar waiting for the melody channel and lyric choice. */
  const [midiImport, setMidiImport] = useState<{
    fileName: string;
    song: ParsedMidi;
    channel: number;
    lines: Line[];
    withLyrics: boolean;
    /** Render a WAV from the Windows soundfont so the song can be heard. */
    renderAudio: boolean;
  } | null>(null);

  // Menu labels, dialogues and toasts follow the interface language.
  useEffect(() => {
    applyLanguage();
  }, [lang]);

  const engine = useMemo(() => new AudioEngine(), []);
  const linesRef = useRef(project.lines);
  linesRef.current = project.lines;
  const projectRef = useRef(project);
  projectRef.current = project;
  const bgRef = useRef(background);
  bgRef.current = background;
  const audioDataRef = useRef('');
  const bgDataRef = useRef('');
  const tapRef = useRef<{ lineId: string | null; wordIndex: number }>({ lineId: null, wordIndex: 0 });
  const audioNameRef = useRef(audioName);
  audioNameRef.current = audioName;
  /** Signature of the last written draft; unchanged work is not written again. */
  const draftSigRef = useRef('');
  /** Content baseline of a project that was just opened or restored. */
  const baselineSigRef = useRef('');
  /** Set after an open so the next autosave pass records the baseline, not an edit. */
  const baselinePendingRef = useRef(false);
  const autosaveWarnedRef = useRef(false);
  const cancelRef = useRef<{ cancelled: boolean }>({ cancelled: false });
  const toastTimer = useRef<number | undefined>(undefined);

  const refreshLibrary = useCallback(() => {
    void listProjects().then(setLibrary);
  }, []);

  useEffect(() => {
    refreshLibrary();
  }, [refreshLibrary]);

  useEffect(() => {
    if (!soundfontBridgeAvailable()) return;
    void soundfontInfo().then((info) => setSoundfontName(info.name));
  }, []);

  const audioInput = useRef<HTMLInputElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const lyricInput = useRef<HTMLInputElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);

  const notify = useCallback((message: string) => {
    setToast(t(message));
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(''), 3600);
  }, []);

  const chooseMidiSoundfont = useCallback(async () => {
    try {
      const result = await chooseSoundfont();
      if (!result.custom) return;
      setSoundfontName(result.name);
      notify(`Soundfont: ${result.name}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'That soundfont could not be read.');
    }
  }, [notify]);

  const useWindowsSoundfont = useCallback(async () => {
    try {
      const name = await resetSoundfont();
      setSoundfontName(name);
      notify(`Soundfont: ${name}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The Windows soundfont could not be restored.');
    }
  }, [notify]);

  // The phone build reports file saves through a DOM event, because the save
  // helpers live in utils and have no access to the toast state.
  useEffect(() => {
    const onNotice = (event: Event) => {
      const message = (event as CustomEvent<string>).detail;
      if (message) notify(message);
    };
    window.addEventListener('karaoke-notice', onNotice);
    return () => window.removeEventListener('karaoke-notice', onNotice);
  }, [notify]);

  /* ------------------------------------------------------------- autosave */

  /** Cheap fingerprint of the current work; unchanged work is not written twice. */
  const draftSignature = useCallback(() => {
    const bg = bgRef.current;
    const background =
      bgDataRef.current && bg.kind !== 'none' ? `${bg.kind}:${bg.name}:${bgDataRef.current.length}` : '';
    return [JSON.stringify(projectRef.current), audioDataRef.current.length, audioNameRef.current, background].join('|');
  }, []);

  const flushDraft = useCallback(async () => {
    const p = projectRef.current;
    const bg = bgRef.current;
    const hasMedia = !!audioDataRef.current || bg.kind !== 'none';
    if (!p.lines.length && !hasMedia) return;

    const background =
      bgDataRef.current && bg.kind !== 'none'
        ? { data: bgDataRef.current, kind: bg.kind, name: bg.name }
        : null;
    // Compare only cheap fields: the media data URLs can be tens of megabytes.
    const signature = draftSignature();
    if (signature === baselineSigRef.current) return;
    if (signature === draftSigRef.current) return;

    const ok = await saveDraft({
      savedAt: Date.now(),
      project: p,
      audio: audioDataRef.current ? { data: audioDataRef.current, name: audioNameRef.current } : null,
      background,
    });
    if (ok) {
      draftSigRef.current = signature;
      autosaveWarnedRef.current = false;
    } else if (!autosaveWarnedRef.current) {
      autosaveWarnedRef.current = true;
      notify('Autosave failed — storage on this computer is full.');
    }
  }, [draftSignature, notify]);

  // Look for a previous draft once, before anything can overwrite it.
  useEffect(() => {
    let alive = true;
    void loadDraft().then((found) => {
      if (!alive) return;
      if (found && (found.project.lines.length > 0 || found.audio || found.background)) setDraft(found);
      setDraftReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  // Periodic save, plus one when the window is hidden (closing, alt-tab, sleep).
  useEffect(() => {
    if (!draftReady || draft) return;
    const timer = window.setInterval(() => void flushDraft(), AUTOSAVE_INTERVAL_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') void flushDraft();
    };
    const onPageHide = () => void flushDraft();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [draftReady, draft, flushDraft]);

  // Short quiet period after an edit, so tap sync and lyric typing land on disk fast.
  useEffect(() => {
    if (!draftReady || draft) return;
    if (baselinePendingRef.current) {
      baselinePendingRef.current = false;
      baselineSigRef.current = draftSignature();
      return;
    }
    const timer = window.setTimeout(() => void flushDraft(), AUTOSAVE_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [project, audioName, background, draftReady, draft, flushDraft, draftSignature]);

  const restoreDraft = useCallback(async () => {
    const found = draft;
    if (!found) return;
    setBusyLabel('Restoring autosaved draft…');
    try {
      setProject({
        ...found.project,
        version: 1,
        style: {
          ...DEFAULT_STYLE,
          ...found.project.style,
          rows: cloneRows(found.project.style.rows),
        },
        lines: [...found.project.lines].sort((a, b) => a.start - b.start),
        midi: found.project.midi
          ? {
              ...found.project.midi,
              // Drafts saved before this version have no instrument name.
              channels: found.project.midi.channels.map((c) => ({
                ...c,
                instrument: channelInstrument(c),
              })),
            }
          : undefined,
      });
      setSelectedId(found.project.lines[0]?.id ?? null);
      engine.pause();
      engine.seek(0);
      setNow(0);
      setAudioName('');
      audioDataRef.current = '';
      bgDataRef.current = '';

      if (found.audio) {
        audioDataRef.current = found.audio.data;
        const file = await dataUrlToFile(found.audio.data, found.audio.name || 'audio.mp3');
        await engine.load(file);
        engine.setVolume(volume);
        setAudioName(found.audio.name || file.name);
      }
      if (found.background) {
        bgDataRef.current = found.background.data;
        const url = found.background.data;
        if (found.background.kind === 'video') {
          const video = await loadVideo(url);
          syncVideoClock(video, 0, false);
          setBackground({ kind: 'video', name: found.background.name, url, video, image: null });
        } else {
          const image = await loadImage(url);
          setBackground({ kind: 'image', name: found.background.name, url, image, video: null });
        }
      } else {
        setBackground({ kind: 'none', name: '' });
      }

      setDraft(null);
      draftSigRef.current = '';
      baselinePendingRef.current = true;
      setWelcome(false);
      setDocId('');
      notify(`Draft restored — ${found.project.lines.length} lines.`);
    } catch {
      notify('The autosaved draft could not be restored.');
    } finally {
      setBusyLabel('');
    }
  }, [draft, engine, volume, notify]);

  const discardDraft = useCallback(() => {
    setDraft(null);
    draftSigRef.current = '';
    void clearDraft();
    notify('Draft discarded.');
  }, [notify]);

  /**
   * An unreviewed autosaved draft pauses autosave (the slot is single), so every
   * action that moves on to other work asks once before dropping it.
   */
  const settleDraft = useCallback(() => {
    if (!draft) return true;
    if (!window.confirm('There is unsaved autosaved work. Discard it and continue?')) return false;
    setDraft(null);
    draftSigRef.current = '';
    void clearDraft();
    return true;
  }, [draft]);

  /* --------------------------------------------------------------- clock */

  useEffect(() => {
    engine.onEnded = () => setPlaying(false);
    let raf = 0;
    let last = 0;
    const tick = (ts: number) => {
      if (ts - last > 40) {
        setNow(engine.currentTime);
        setPlaying(engine.playing);
        syncVideoClock(bgRef.current.video, engine.currentTime, engine.playing);
        last = ts;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      engine.onEnded = null;
    };
  }, [engine]);

  // A freshly loaded background video starts paused: put it on the clock right away.
  useEffect(() => {
    const video = background.video;
    if (!video) return;
    video.loop = true;
    video.muted = true;
    syncVideoClock(video, engine.currentTime, engine.playing);
  }, [background, engine]);

  /* ------------------------------------------------------------- editing */

  const updateStyle = useCallback((patch: Partial<Style>) => {
    setProject((p) => ({ ...p, style: { ...p.style, ...patch } }));
  }, []);

  /**
   * A preference is saved for this computer and also applied to the open
   * project, so changing the font or the background colour shows at once.
   */
  const applySettings = useCallback(
    (patch: Partial<AppSettings>) => {
      setSettings((prev) => {
        const next = { ...prev, ...patch };
        saveSettings(next);
        return next;
      });
      const style: Partial<Style> = {};
      if (patch.defaultFont !== undefined) style.fontFamily = patch.defaultFont;
      if (patch.bgColor !== undefined) style.bgColor = patch.bgColor;
      if (patch.lineLeadIn !== undefined) style.lineLeadIn = patch.lineLeadIn;
      if (patch.holdTime !== undefined) style.holdTime = patch.holdTime;
      if (patch.fadeEnabled !== undefined) style.fadeEnabled = patch.fadeEnabled;
      if (patch.fadeIn !== undefined) style.fadeIn = patch.fadeIn;
      if (patch.fadeOut !== undefined) style.fadeOut = patch.fadeOut;
      if (patch.midiView !== undefined) {
        style.midiView = patch.midiView;
        style.showMidiVisualizer = false;
      }
      if (patch.showNoteHighway !== undefined) style.showNoteHighway = patch.showNoteHighway;
      if (Object.keys(style).length) updateStyle(style);
    },
    [updateStyle],
  );

  /** Click on the channel card in the preview: mute or unmute that channel. */
  const toggleMidiMute = useCallback((channel: number) => {
    setProject((p) => {
      if (!p.midi) return p;
      const muted = p.midi.muted ?? [];
      const next = muted.includes(channel) ? muted.filter((c) => c !== channel) : [...muted, channel];
      return { ...p, midi: { ...p.midi, muted: next } };
    });
  }, []);

  const updateLine = useCallback((id: string, patch: Partial<Line>) => {
    setProject((p) => {
      const lines = p.lines
        .map((line) => {
          if (line.id !== id) return line;
          const merged: Line = { ...line, ...patch };
          if (patch.text !== undefined && patch.text !== line.text && line.words.length > 0) {
            merged.words = distributeWords(patch.text, merged.start, merged.end);
          }
          if (merged.end <= merged.start) merged.end = merged.start + 0.1;
          return merged;
        })
        .sort((a, b) => a.start - b.start);
      return { ...p, lines };
    });
  }, []);

  const applySongInfo = useCallback((songInfo: SongInfo) => {
    setProject((p) => ({ ...p, songInfo }));
    setSongInfoOpen(false);
  }, []);

  /** Replace the text of one syllable and keep the line text in step, spaces intact. */
  const applyWordEdit = useCallback((lineId: string, wordIndex: number, nextText: string) => {
    setProject((p) => ({
      ...p,
      lines: p.lines.map((line) => {
        if (line.id !== lineId) return line;
        const words = line.words.map((w, i) => (i === wordIndex ? { ...w, text: nextText } : w));
        const aligned = alignWords(line.text, line.words.map((w) => w.text));
        const text = aligned
          ? aligned.gaps.map((gap, i) => gap + (words[i]?.text ?? '')).join('') + aligned.tail
          : words.map((w) => w.text).join(' ');
        return { ...line, words, text };
      }),
    }));
    setWordEdit(null);
  }, []);

  const addLine = useCallback(() => {
    const start = Math.max(0, engine.currentTime);
    const line: Line = { id: uid(), start, end: start + 2.6, text: '', words: [] };
    setProject((p) => ({ ...p, lines: [...p.lines, line].sort((a, b) => a.start - b.start) }));
    setSelectedId(line.id);
  }, [engine]);

  const toggleRow = useCallback(
    (id: string) => {
      const line = linesRef.current.find((l) => l.id === id);
      if (!line) return;
      const row = rowOf(line) === 0 ? 1 : 0;
      setProject((p) => ({
        ...p,
        lines: p.lines.map((l) => (l.id === id ? { ...l, row } : l)),
      }));
      notify(`Line moved to lyric row ${row + 1}.`);
    },
    [notify],
  );

  const splitRows = useCallback(() => {
    const next = assignLyricRows(linesRef.current);
    const count = next.filter((l) => rowOf(l) === 1).length;
    setProject((p) => ({ ...p, lines: next }));
    notify(
      count
        ? `${count} overlapping line${count === 1 ? '' : 's'} placed on the second row.`
        : 'No overlapping lines — everything fits on row 1.',
    );
  }, [notify]);

  const removeLine = useCallback((id: string) => {
    setProject((p) => ({ ...p, lines: p.lines.filter((l) => l.id !== id) }));
    setSelectedId((cur) => (cur === id ? null : cur));
    tapRef.current = { lineId: null, wordIndex: 0 };
  }, []);

  const shiftAll = useCallback(
    (delta: number) => {
      setProject((p) => ({
        ...p,
        lines: p.lines.map((line) => ({
          ...line,
          start: Math.max(0, line.start + delta),
          end: Math.max(0.1, line.end + delta),
          words: line.words.map((w) => ({ ...w, start: Math.max(0, w.start + delta), end: Math.max(0, w.end + delta) })),
        })),
      }));
      notify(`Shifted all lines by ${delta > 0 ? '+' : ''}${delta.toFixed(2)}s`);
    },
    [notify],
  );

  /* -------------------------------------------------------------- syncing */

  const tapLine = useCallback(() => {
    const t = engine.currentTime;
    const lines = linesRef.current;
    if (!lines.length) {
      notify('There are no lyric lines to sync.');
      return;
    }
    let index = lines.findIndex((l) => l.id === selectedId);
    if (index < 0) index = lines.findIndex((l) => l.start > t);
    if (index < 0) index = lines.length - 1;
    const next = lines.map((line, i) => {
      if (i === index) return { ...line, start: t, end: Math.max(t + 0.3, line.end) };
      if (i === index - 1) return { ...line, end: Math.max(line.start + 0.1, t) };
      return line;
    });
    setProject((p) => ({ ...p, lines: next }));
    setSelectedId(next[index + 1]?.id ?? next[index].id);
  }, [engine, selectedId, notify]);

  const tapWord = useCallback(() => {
    const t = engine.currentTime;
    const line = linesRef.current.find((l) => l.id === selectedId);
    if (!line) {
      notify('Select the line you want to syllable-sync.');
      return;
    }
    if (line.words.length < 2) {
      notify('Generate syllables for this line first.');
      return;
    }
    const state = tapRef.current;
    if (state.lineId !== line.id) {
      state.lineId = line.id;
      state.wordIndex = 0;
    }
    const i = Math.min(state.wordIndex, line.words.length);
    const words = line.words.map((w) => ({ ...w }));
    if (i === 0) {
      words[0].start = t;
      words[0].end = Math.max(t + 0.08, words[0].end);
    } else if (i < words.length) {
      words[i - 1].end = Math.max(words[i - 1].start + 0.05, t);
      words[i].start = t;
      words[i].end = Math.max(t + 0.08, words[i].end);
    } else {
      words[words.length - 1].end = Math.max(words[words.length - 1].start + 0.05, t);
    }
    const patch: Partial<Line> = { words };
    if (i === 0) patch.start = t;
    if (i === words.length) patch.end = Math.max(t, line.start + 0.3);
    updateLine(line.id, patch);
    state.wordIndex = i + 1;
    if (state.wordIndex > words.length) {
      state.wordIndex = 0;
      const nextLine = linesRef.current[linesRef.current.findIndex((l) => l.id === line.id) + 1];
      if (nextLine) setSelectedId(nextLine.id);
    }
  }, [engine, selectedId, updateLine, notify]);

  const tap = useCallback(() => {
    if (tapMode === 'line') tapLine();
    else if (tapMode === 'word') tapWord();
  }, [tapMode, tapLine, tapWord]);

  const autoDistribute = useCallback(() => {
    const lines = linesRef.current;
    if (!lines.length) {
      notify('Add lyric lines first.');
      return;
    }
    const duration = engine.duration || 180;
    const padStart = Math.min(2, duration * 0.02);
    const padEnd = Math.min(3, duration * 0.03);
    const span = Math.max(1, duration - padStart - padEnd);
    const step = span / lines.length;
    const next = lines.map((line, i) => ({
      ...line,
      start: padStart + step * i,
      end: padStart + step * (i + 1) - Math.min(0.15, step * 0.12),
      words: [],
    }));
    setProject((p) => ({ ...p, lines: next }));
    notify('Lines spread evenly across the audio.');
  }, [engine, notify]);

  const generateWords = useCallback(() => {
    const lines = linesRef.current;
    const line = lines.find((l) => l.id === selectedId) ?? lines[0];
    if (!line) {
      notify('Add a lyric line first.');
      return;
    }
    const words = distributeWords(line.text, line.start, line.end);
    if (words.length < 2) {
      notify('That line only has one syllable.');
      return;
    }
    updateLine(line.id, { words });
    setSelectedId(line.id);
    notify(`Created ${words.length} syllable slots — use Word tap to fine tune.`);
  }, [selectedId, updateLine, notify]);

  /* ---------------------------------------------------------------- media */

  const onAudioChosen = useCallback(
    async (file: File) => {
      setBusyLabel('Decoding audio…');
      try {
        await engine.load(file);
        engine.setVolume(volume);
        audioDataRef.current = await fileToDataUrl(file);
        setAudioName(file.name);
        setProject((p) => ({ ...p, title: p.title === 'Untitled' ? baseName(file.name) : p.title }));
        setNow(0);
        notify(`Loaded “${file.name}” — ${formatTime(engine.duration)}`);
      } catch {
        notify('That audio file could not be decoded.');
      } finally {
        setBusyLabel('');
      }
    },
    [engine, volume, notify],
  );

  const onBackgroundChosen = useCallback(
    async (file: File, kind: 'image' | 'video') => {
      setBusyLabel(kind === 'image' ? 'Loading image…' : 'Loading video…');
      const url = URL.createObjectURL(file);
      try {
        if (kind === 'image') {
          const image = await loadImage(url);
          bgDataRef.current = await fileToDataUrl(file);
          setBackground({ kind: 'image', name: file.name, url, image, video: null });
        } else {
          const video = await loadVideo(url);
          bgDataRef.current = file.size < 60 * 1024 * 1024 ? await fileToDataUrl(file) : '';
          syncVideoClock(video, engine.currentTime, engine.playing);
          setBackground({ kind: 'video', name: file.name, url, video, image: null });
        }
        notify(`Background set: ${file.name}`);
      } catch {
        notify('That file could not be loaded as a background.');
      } finally {
        setBusyLabel('');
      }
    },
    [notify],
  );

  const onLyricsChosen = useCallback(
    async (file: File) => {
      try {
        const ext = (file.name.split('.').pop() || '').toLowerCase();
        if (ext === 'kas') {
          // .kas is Sayatoo's JSON saved as UTF-16LE, so read the bytes, not text().
          const kas = parseKAS(decodeKasBytes(new Uint8Array(await file.arrayBuffer())));
          if (!kas.lines.length) throw new Error('empty');
          const syllables = kas.lines.reduce((n, l) => n + l.words.length, 0);
          setProject((p) => ({
            ...p,
            title: p.title === 'Untitled' ? baseName(file.name) : p.title,
            lines: kas.lines,
            style: {
              ...p.style,
              ...kas.style,
              rows: kas.style.rows ? cloneRows(kas.style.rows) : p.style.rows,
            },
            kas: kas.kas,
          }));
          setSelectedId(kas.lines[0].id);
          notify(
            `Imported ${kas.lines.length} lines / ${syllables} syllables from ${file.name} — Sayatoo .kas (${kas.style.width}×${kas.style.height}, 2 rows).`,
          );
          return;
        }
        if (ext === 'mid' || ext === 'midi' || ext === 'kar') {
          const song = parseMidi(new Uint8Array(await file.arrayBuffer()));
          if (!song.notes.length && !song.lyrics.length) throw new Error('empty');
          const lines = midiLyricsToLines(song.lyrics);
          setMidiImport({
            fileName: file.name,
            song,
            channel: song.defaultChannel,
            lines,
            withLyrics: lines.length > 0,
            renderAudio: song.notes.length > 0 && soundfontBridgeAvailable(),
          });
          return;
        }
        // Read bytes, not text(): lyric files around the web are a mix of UTF-8,
        // Windows-1252 and older Vietnamese code pages.
        const text = decodeTextBytes(new Uint8Array(await file.arrayBuffer()));
        const parsed = parseLyricsFile(file.name, text);
        if (!parsed.length) throw new Error('empty');
        // Guard against files whose timing could not be read: without this every
        // line would sit stacked on 0:00 and the timeline would look stuck.
        const noTiming = parsed.length > 2 && parsed.every((l) => Math.abs(l.start) < 0.001);
        // Imports alternate between the two rows (line 1 → row 1, line 2 → row 2, …)
        // so a song uses both rows without clicking the row column by hand.
        const lines = arrangeRows(
          noTiming
            ? parsed.map((l, i) => {
                const start = i * 3;
                return { ...l, start, end: start + 2.6, words: distributeWords(l.text, start, start + 2.6) };
              })
            : parsed,
        );
        setProject((p) => ({
          ...p,
          title: p.title === 'Untitled' ? baseName(file.name) : p.title,
          lines,
        }));
        setSelectedId(lines[0].id);
        notify(
          noTiming
            ? `Imported ${lines.length} lines from ${file.name} — no timing in the file, spread evenly.`
            : `Imported ${lines.length} lines from ${file.name}`,
        );
      } catch {
        notify('That file could not be read as lyrics or MIDI.');
      }
    },
    [notify],
  );

  const applyMidiImport = useCallback(async () => {
    const pending = midiImport;
    if (!pending) return;
    const { fileName, song, channel, lines, withLyrics, renderAudio } = pending;
    const next = withLyrics ? lines : [];
    setProject((p) => ({
      ...p,
      title: p.title === 'Untitled' ? baseName(fileName) : p.title,
      lines: next,
      midi: {
        fileName,
        channel,
        channels: song.channels,
        notes: song.notes,
        bpm: song.bpm,
        beatsPerBar: song.beatsPerBar,
        muted: [],
      },
    }));
    setSelectedId(next[0]?.id ?? null);
    setMidiImport(null);

    let audioNote = '';
    if (renderAudio && song.notes.length) {
      setBusyLabel('Rendering audio from the soundfont…');
      // Let the label paint before the synchronous render blocks the thread.
      await new Promise((resolve) => setTimeout(resolve, 30));
      try {
        const { file, result } = await renderMidiAudioFile(song, baseName(fileName));
        await engine.load(file);
        engine.setVolume(volume);
        audioDataRef.current = await fileToDataUrl(file);
        setAudioName(file.name);
        setNow(0);
        audioNote = ` · audio track rendered from ${soundfontName || 'the soundfont'} (${result.duration.toFixed(1)}s)`;
      } catch (error) {
        audioNote = ` · soundfont render failed: ${error instanceof Error ? error.message : 'unknown error'}`;
      } finally {
        setBusyLabel('');
      }
    }
    notify(
      `${fileName}: ${song.notes.length} notes on ${song.channels.length} channel${
        song.channels.length === 1 ? '' : 's'
      }${next.length ? `, ${next.length} lyric lines` : ', no lyrics'} — pick the melody channel under the waveform.${audioNote}`,
    );
  }, [midiImport, notify, engine, volume, soundfontName]);

  const setMidiChannel = useCallback((channel: number) => {
    setProject((p) => (p.midi ? { ...p, midi: { ...p.midi, channel } } : p));
  }, []);

  /* -------------------------------------------------------------- project */

  /** Project plus embedded media, as written to every .karaoke.json file. */
  const projectFileText = useCallback(
    () =>
      JSON.stringify(
        {
          ...projectRef.current,
          _media: {
            audio: audioDataRef.current || null,
            audioName,
            background: bgDataRef.current || null,
            backgroundKind: background.kind,
            backgroundName: background.name,
          },
        },
        null,
        2,
      ),
    [audioName, background.kind, background.name],
  );

  const exportProjectFile = useCallback(() => {
    downloadText(projectFileText(), `${safeName(projectRef.current.title)}.karaoke.json`, 'application/json');
    notify('Project file saved to your downloads.');
  }, [projectFileText, notify]);

  /**
   * File → Save project (Ctrl+S): write to the on-computer library, with the
   * audio and background embedded so the welcome screen can reopen it later.
   */
  const saveProject = useCallback(async () => {
    const p = projectRef.current;
    if (!p.lines.length && !audioDataRef.current && background.kind === 'none') {
      notify('There is nothing to save yet.');
      return;
    }
    const id = docId || uid();
    const entry = {
      id,
      title: p.title || 'Untitled',
      savedAt: Date.now(),
      lines: p.lines.length,
      audioName,
      backgroundName: background.kind === 'none' ? '' : background.name,
      duration: engine.duration || 0,
      project: p,
      audio: audioDataRef.current ? { data: audioDataRef.current, name: audioName } : null,
      background:
        bgDataRef.current && background.kind !== 'none'
          ? { data: bgDataRef.current, kind: background.kind, name: background.name }
          : null,
    };
    // Keep a real file too, so the work survives a restart even if browser
    // storage is cleared, and even when that storage is already full.
    const file = await saveProjectCopy(entry.title, projectFileText());
    const ok = await saveProjectToLibrary(entry);
    if (ok || file) {
      setDocId(id);
      // The work is saved, so the crash-recovery draft is no longer unsaved work.
      draftSigRef.current = draftSignature();
      baselineSigRef.current = draftSigRef.current;
      setDraft(null);
      void clearDraft();
      refreshLibrary();
      if (ok && file) notify(`Saved “${entry.title}” to My projects and to a save file.`);
      else if (file) notify(`Saved “${entry.title}” to a save file.`);
      else notify(`Saved “${entry.title}” to My projects.`);
    } else {
      notify('Could not save: storage on this computer is full.');
    }
  }, [docId, audioName, background, engine, draftSignature, notify, refreshLibrary, projectFileText]);

  /** Apply a project file or library entry (project plus embedded media). */
  const applyProjectPayload = useCallback(
    async (
      raw: Project & {
        _media?: {
          audio?: string | null;
          audioName?: string;
          background?: string | null;
          backgroundKind?: 'image' | 'video';
          backgroundName?: string;
        };
      },
      fallbackName: string,
    ) => {
        const lines = (Array.isArray(raw.lines) ? raw.lines : []).map((line): Line => ({
          id: line.id || uid(),
          start: Number(line.start) || 0,
          end: Number(line.end) || 1,
          text: String(line.text ?? ''),
          words: Array.isArray(line.words)
            ? line.words.map((w) => ({ text: String(w.text), start: Number(w.start) || 0, end: Number(w.end) || 0 }))
            : [],
          row: line.row === 1 ? 1 : 0,
        }));
        const midi = raw.midi && Array.isArray(raw.midi.notes)
          ? {
              fileName: String(raw.midi.fileName || 'midi'),
              channel: Number(raw.midi.channel) || 0,
              channels: Array.isArray(raw.midi.channels)
                ? raw.midi.channels.map((c) => ({
                    channel: Number(c.channel) || 0,
                    name: String(c.name || ''),
                    notes: Number(c.notes) || 0,
                    program: Number(c.program) || 0,
                    instrument:
                      typeof c.instrument === 'string' && c.instrument
                        ? c.instrument
                        : instrumentName(Number(c.program) || 0, Number(c.channel) || 0),
                  }))
                : [],
              notes: raw.midi.notes.map((n) => ({
                start: Number(n.start) || 0,
                end: Number(n.end) || 0,
                pitch: Number(n.pitch) || 60,
                channel: Number(n.channel) || 0,
                velocity: Number(n.velocity) || 100,
              })),
              bpm: Number(raw.midi.bpm) || undefined,
              beatsPerBar: Number(raw.midi.beatsPerBar) || undefined,
              muted: Array.isArray(raw.midi.muted)
                ? raw.midi.muted.map((c) => Number(c) || 0)
                : [],
            }
          : undefined;
        setProject({
          version: 1,
          title: raw.title || baseName(fallbackName),
          lines: lines.sort((a, b) => a.start - b.start),
          style: { ...DEFAULT_STYLE, ...(raw.style || {}) },
          kas: raw.kas,
          midi,
        });
        setSelectedId(null);
        engine.pause();
        setAudioName('');
        audioDataRef.current = '';

        const media = raw._media;
        if (media?.audio) {
          audioDataRef.current = media.audio;
          const audioFile = await dataUrlToFile(media.audio, media.audioName || 'audio.mp3');
          await engine.load(audioFile);
          engine.setVolume(volume);
          setAudioName(audioFile.name);
        }
        if (media?.background) {
          bgDataRef.current = media.background;
          const url = media.background;
          if (media.backgroundKind === 'video') {
            const video = await loadVideo(url);
            setBackground({ kind: 'video', name: media.backgroundName || 'video', url, video, image: null });
          } else {
            const image = await loadImage(url);
            setBackground({ kind: 'image', name: media.backgroundName || 'image', url, image, video: null });
          }
        } else {
          setBackground({ kind: 'none', name: '' });
          bgDataRef.current = '';
        }
      baselinePendingRef.current = true;
    },
    [engine, volume, notify],
  );

  const openProject = useCallback(
    async (file: File) => {
      if (!settleDraft()) return;
      setBusyLabel('Opening project…');
      try {
        const raw = JSON.parse(await file.text()) as Project & {
          _media?: {
            audio?: string | null;
            audioName?: string;
            background?: string | null;
            backgroundKind?: 'image' | 'video';
            backgroundName?: string;
          };
        };
        await applyProjectPayload(raw, file.name);
        setDocId('');
        setWelcome(false);
        notify('Project loaded.');
      } catch {
        notify('That file is not a valid Karaoke Studio project.');
      } finally {
        setBusyLabel('');
      }
    },
    [applyProjectPayload, settleDraft, notify],
  );

  const openLibraryEntry = useCallback(
    async (id: string) => {
      if (!settleDraft()) return;
      setBusyLabel('Opening saved project…');
      try {
        const entry = await loadLibraryProject(id);
        if (!entry) {
          notify('That saved project is gone.');
          refreshLibrary();
          return;
        }
        await applyProjectPayload(
          {
            ...entry.project,
            _media: {
              audio: entry.audio?.data ?? null,
              audioName: entry.audio?.name || '',
              background: entry.background?.data ?? null,
              backgroundKind: entry.background?.kind,
              backgroundName: entry.background?.name || '',
            },
          },
          entry.title,
        );
        setDocId(entry.id);
        setWelcome(false);
        notify(`Opened “${entry.title}”.`);
      } catch {
        notify('That saved project could not be opened.');
      } finally {
        setBusyLabel('');
      }
    },
    [applyProjectPayload, settleDraft, notify, refreshLibrary],
  );

  const removeLibraryEntry = useCallback(
    async (id: string) => {
      const ok = await deleteLibraryProject(id);
      if (docId === id) setDocId('');
      refreshLibrary();
      notify(ok ? 'Project deleted from this computer.' : 'Could not delete that project.');
    },
    [docId, refreshLibrary, notify],
  );

  const newProject = useCallback(() => {
    if (projectRef.current.lines.length && !window.confirm('Discard the current project?')) return;
    engine.pause();
    engine.seek(0);
    const fresh = createProject();
    setProject({ ...fresh, style: { ...fresh.style, ...settingsToStyle(settings) } });
    setSelectedId(null);
    setAudioName('');
    setBackground({ kind: 'none', name: '' });
    audioDataRef.current = '';
    bgDataRef.current = '';
    draftSigRef.current = '';
    void clearDraft();
    setDocId('');
    setWelcome(false);
    notify('New project.');
  }, [engine, notify, settings]);

  /* --------------------------------------------------------------- export */

  const exportText = useCallback(
    (format: 'srt' | 'srt-styled' | 'lrc' | 'krc' | 'ttml' | 'kas' | 'ass') => {
      const p = projectRef.current;
      if (!p.lines.length) {
        notify('There is nothing to export yet.');
        return;
      }
      const base = safeName(p.title);
      if (format === 'srt') downloadText(toSRT(p.lines), `${base}.srt`, 'application/x-subrip');
      else if (format === 'srt-styled')
        downloadText(toSRTStyled(p.lines, p), `${base}-styled.srt`, 'application/x-subrip');
      else if (format === 'lrc') downloadText(toLRC(p.lines, p), `${base}.lrc`, 'text/plain');
      else if (format === 'krc') downloadText(toKRC(p.lines, p), `${base}.krc`, 'text/plain');
      else if (format === 'kas')
        downloadBlob(new Blob([encodeKasText(toKAS(p.lines, p))], { type: 'text/plain' }), `${base}.kas`);
      else if (format === 'ass') downloadText(toASS(p.lines, p), `${base}.ass`, 'text/plain');
      else downloadText(toTTML(p.lines, p), `${base}.ttml`, 'application/ttml+xml');
      notify(`${format.toUpperCase()} exported (${p.lines.length} lines).`);
    },
    [notify],
  );

  const exportPng = useCallback(async () => {
    try {
      const blob = await canvasToPng(projectRef.current, bgRef.current, engine.currentTime);
      downloadBlob(blob, `${safeName(projectRef.current.title)}-${Math.round(engine.currentTime * 1000)}ms.png`);
      notify('Frame exported as PNG.');
    } catch (e) {
      notify(`Frame export failed: ${(e as Error).message}`);
    }
  }, [engine, notify]);

  const exportVideo = useCallback(() => {
    const p = projectRef.current;
    if (!engine.hasAudio) {
      notify('Import an audio file first.');
      return;
    }
    if (!p.lines.length) {
      notify('Add lyrics before rendering a video.');
      return;
    }
    setExportProgress(0);
    setExportStage('options');
  }, [engine, notify]);

  const startExport = useCallback(
    async (choice: ExportChoice) => {
      const p = projectRef.current;
      cancelRef.current = { cancelled: false };
      setExportStage('progress');
      setExportProgress(0);
      engine.pause();
      try {
        // The desktop build encodes offline with ffmpeg; the browser build can only
        // record the canvas in real time.
        const offline = await ffmpegRenderAvailable();
        setFfmpegRender(offline);
        const height = choice.height;
        const width = Math.max(16, Math.round((height * p.style.width) / p.style.height / 2) * 2);
        if (offline) {
          const result = await renderVideoFfmpeg(p, bgRef.current, engine, {
            audioDataUrl: audioDataRef.current,
            suggestedName: safeName(p.title),
            width,
            height,
            fps: choice.fps,
            format: choice.format,
            signal: cancelRef.current,
            onProgress: (ratio) => setExportProgress(ratio),
          });
          if ('canceled' in result) notify('Render cancelled.');
          else notify(`Video exported with ffmpeg: ${result.path}`);
        } else {
          const { blob, extension } = await recordVideo(engine, p, bgRef.current, {
            fps: choice.fps,
            width,
            height,
            format: choice.format,
            signal: cancelRef.current,
            onProgress: (ratio) => setExportProgress(ratio),
          });
          downloadBlob(blob, `${safeName(p.title)}.${extension}`);
          notify(`Video exported (${extension.toUpperCase()}, ${(blob.size / 1048576).toFixed(1)} MB).`);
        }
      } catch (e) {
        notify(`Video export failed: ${(e as Error).message}`);
      } finally {
        setExportStage('closed');
        setExportProgress(0);
        setFfmpegRender(false);
      }
    },
    [engine, notify],
  );

  /* --------------------------------------------------------------- paste */

  const applyPaste = useCallback(() => {
    const parsed = parsePlainText(pasteText);
    if (!parsed.length) {
      notify('Nothing to import.');
      return;
    }
    let next = parsed;
    if (pasteSpread) {
      const duration = engine.duration || parsed.length * 3;
      const step = Math.max(0.6, (duration - 2) / parsed.length);
      next = parsed.map((line, i) => ({
        ...line,
        start: 1 + step * i,
        end: 1 + step * (i + 1) - Math.min(0.15, step * 0.12),
      }));
    }
    // Pasted lyrics alternate rows exactly like a file import.
    setProject((p) => ({ ...p, lines: arrangeRows(pasteAppend ? [...p.lines, ...next] : next) }));
    setSelectedId(next[0]?.id ?? null);
    setPasteOpen(false);
    setPasteText('');
    notify(`Imported ${next.length} lines.`);
  }, [pasteText, pasteSpread, pasteAppend, engine, notify]);

  /* ------------------------------------------------------------ shortcuts */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
      if (typing) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveProject();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (engine.playing) engine.pause();
        else engine.play();
        setPlaying(engine.playing);
        return;
      }
      if (e.key === 'Enter' && tapMode !== 'off') {
        e.preventDefault();
        tap();
        return;
      }
      if (e.key === 'ArrowLeft') {
        engine.seek(engine.currentTime - (e.shiftKey ? 5 : 1));
        return;
      }
      if (e.key === 'ArrowRight') {
        engine.seek(engine.currentTime + (e.shiftKey ? 5 : 1));
        return;
      }
      if (e.key === 'Delete' && selectedId) {
        removeLine(selectedId);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [engine, tap, tapMode, selectedId, removeLine, saveProject]);

  /* -------------------------------------------------------------- menus */

  const activeId = useMemo(() => project.lines.find((l) => now >= l.start && now < l.end)?.id ?? null, [project.lines, now]);

  const menus: MenuDef[] = useMemo(
    () => [
      {
        title: 'File',
        items: [
          { label: 'Welcome / My projects', onClick: () => { refreshLibrary(); setWelcome(true); } },
          { sep: true },
          { label: 'New project', hint: 'Ctrl+N', onClick: newProject },
          { label: 'Open project file…', onClick: () => projectInput.current?.click() },
          { label: 'Save project', hint: 'Ctrl+S', onClick: saveProject },
          { label: 'Save a copy as .json…', onClick: exportProjectFile },
          {
            label: 'Open save folder',
            disabled: !saveFilesAvailable(),
            onClick: () => {
              void revealSaveFolder().then((opened) => {
                if (!opened) notify('The save folder could not be opened.');
              });
            },
          },
          { sep: true },
          { label: 'Browse YouTube…', onClick: () => setYtOpen(true) },
          { sep: true },
          { label: 'Import audio…', onClick: () => audioInput.current?.click() },
          { label: 'Import background image…', onClick: () => imageInput.current?.click() },
          { label: 'Import background video…', onClick: () => videoInput.current?.click() },
          {
            label: 'Import lyrics / MIDI (SRT / LRC / KRC / TTML / KAS / MID / KAR / TXT)…',
            onClick: () => lyricInput.current?.click(),
          },
          { sep: true },
          { label: 'Export SRT', onClick: () => exportText('srt') },
          { label: 'Export SRT (styled)', onClick: () => exportText('srt-styled') },
          { label: 'Export LRC', onClick: () => exportText('lrc') },
          { label: 'Export KRC (karaoke)', onClick: () => exportText('krc') },
          { label: 'Export KAS (Sayatoo)', onClick: () => exportText('kas') },
          { label: 'Export ASS (Aegisub)', onClick: () => exportText('ass') },
          { label: 'Export TTML', onClick: () => exportText('ttml') },
          { label: 'Render video…', hint: 'WebM / MP4', onClick: exportVideo },
          { label: 'Export current frame (PNG)', onClick: exportPng },
        ],
      },
      {
        title: 'Edit',
        items: [
          { label: 'Add line at playhead', onClick: addLine },
          { label: 'Delete selected line', hint: 'Del', disabled: !selectedId, onClick: () => selectedId && removeLine(selectedId) },
          {
            label: 'Move selected line to the other row',
            disabled: !selectedId,
            onClick: () => selectedId && toggleRow(selectedId),
          },
          { sep: true },
          { label: 'Generate syllables', onClick: generateWords },
          { label: 'Remove syllable timings', onClick: () => setProject((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l, words: [] })) })) },
          { label: 'Spread lines evenly', onClick: autoDistribute },
          { label: 'Split overlapping lines into 2 rows', onClick: splitRows },
          { sep: true },
          { label: 'Shift all lines +0.10s', onClick: () => shiftAll(0.1) },
          { label: 'Shift all lines −0.10s', onClick: () => shiftAll(-0.1) },
          { sep: true },
          {
            label: 'Clear all lyrics',
            onClick: () => {
              if (window.confirm('Remove all lyric lines?')) {
                setProject((p) => ({ ...p, lines: [] }));
                setSelectedId(null);
              }
            },
          },
        ],
      },
      {
        title: 'View',
        items: [
          { label: `${project.style.showNext ? '✓ ' : ''}Show next line`, onClick: () => updateStyle({ showNext: !project.style.showNext }) },
          {
            label: 'Center text horizontally',
            onClick: () =>
              updateStyle({
                align: 'center',
                posX: Math.round(project.style.width / 2),
                rows: undefined,
              }),
          },
          { label: 'Reset style', onClick: () => updateStyle({ ...DEFAULT_STYLE, width: project.style.width, height: project.style.height }) },
          { sep: true },
          { label: 'Background dim +10%', onClick: () => updateStyle({ bgDim: clamp(project.style.bgDim + 0.1, 0, 1) }) },
          { label: 'Background dim −10%', onClick: () => updateStyle({ bgDim: clamp(project.style.bgDim - 0.1, 0, 1) }) },
        ],
      },
      {
        title: 'Tools',
        items: [
          { label: `${tapMode === 'line' ? '✓ ' : ''}Line tap sync`, onClick: () => setTapMode(tapMode === 'line' ? 'off' : 'line') },
          { label: `${tapMode === 'word' ? '✓ ' : ''}Word tap sync`, onClick: () => setTapMode(tapMode === 'word' ? 'off' : 'word') },
          { sep: true },
          { label: 'Separate vocals / instrumental…', onClick: () => setStemOpen(true) },
          { sep: true },
          { label: 'Song info & structure…', onClick: () => setSongInfoOpen(true) },
          { sep: true },
          { label: 'Paste lyrics…', onClick: () => setPasteOpen(true) },
          { label: 'Generate syllables for selection', onClick: generateWords },
          { label: 'Spread lines evenly', onClick: autoDistribute },
          { label: 'Split overlapping lines into 2 rows', onClick: splitRows },
        ],
      },
      {
        title: 'Settings',
        items: [
          { label: 'Settings…', hint: 'Ctrl+,', onClick: () => setSettingsOpen(true) },
          { sep: true },
          { label: `${lang === 'en' ? '✓ ' : ''}English`, onClick: () => setLang('en') },
          { label: `${lang === 'vi' ? '✓ ' : ''}Tiếng Việt`, onClick: () => setLang('vi') },
        ],
      },
      {
        title: 'Help',
        items: [
          { label: 'Keyboard shortcuts', hint: 'F1', onClick: () => setAboutOpen(true) },
          { label: 'About Karaoke Studio', onClick: () => setAboutOpen(true) },
        ],
      },
    ],
    [
      project.style,
      lang,
      selectedId,
      tapMode,
      newProject,
      saveProject,
      exportProjectFile,
      notify,
      exportText,
      exportVideo,
      exportPng,
      addLine,
      removeLine,
      toggleRow,
      splitRows,
      generateWords,
      autoDistribute,
      shiftAll,
      updateStyle,
      refreshLibrary,
    ],
  );

  /* ---------------------------------------------------------------- view */

  const togglePlay = () => {
    if (engine.playing) engine.pause();
    else engine.play();
    setPlaying(engine.playing);
  };

  const seek = useCallback(
    (t: number) => {
      engine.seek(t);
      setNow(engine.currentTime);
    },
    [engine],
  );

  const openPaste = useCallback(() => setPasteOpen(true), []);

  const setVol = (v: number) => {
    setVolume(v);
    engine.setVolume(v);
  };

  return (
    <div className={`app${welcome ? ' is-welcome' : ''}`} data-pane={pane}>
      {/* Phone only: a compact header with a way back to the project list. */}
      {!welcome && (
        <div className="phone-head">
          <button
            className="ph-back"
            aria-label="My projects"
            onClick={() => {
              refreshLibrary();
              setWelcome(true);
            }}
          >
            ‹ <span>{t('Back')}</span>
          </button>
          <div className="ph-title">
            <b>{project.title || 'Untitled'}</b>
            <small>{audioName || t('no audio')}</small>
          </div>
          <div className="ph-actions">
            <button className="ph-icon" aria-label="About" onClick={() => setAboutOpen(true)}>
              i
            </button>
            <button className="ph-icon" aria-label="Settings" onClick={() => setSettingsOpen(true)}>
              ⚙
            </button>
            <button className="ph-save" aria-label="Save project" onClick={() => void saveProject()}>
              ⤓
            </button>
          </div>
        </div>
      )}
      <MenuBar menus={menus} documentName={`${project.title}${audioName ? ' — ' + audioName : ''}`} />

      {welcome ? (
        <Welcome
          library={library}
          draft={draft}
          current={{ title: project.title, lines: project.lines.length, audioName, saved: !!docId }}
          onNew={() => {
            if (!settleDraft()) return;
            newProject();
          }}
          onOpenFile={() => projectInput.current?.click()}
          onOpenEntry={(id) => void openLibraryEntry(id)}
          onDeleteEntry={(id) => void removeLibraryEntry(id)}
          onRestoreDraft={() => void restoreDraft()}
          onDiscardDraft={discardDraft}
          onImportAudio={() => settleDraft() && audioInput.current?.click()}
          onImportVideo={() => settleDraft() && videoInput.current?.click()}
          onImportLyrics={() => settleDraft() && lyricInput.current?.click()}
          onYouTube={() => setYtOpen(true)}
          onClose={() => settleDraft() && setWelcome(false)}
        />
      ) : (
        <>
      <div className="workspace">
        {/* Phone, held sideways: the panel switch sits in the right column. */}
        <nav className="mobile-tabs sidebar-tabs" aria-label="Editor panels">
          {([
            ['lyrics', 'Lyrics', '☰'],
            ['style', 'Style', '🎨'],
          ] as const).map(([key, label, icon]) => (
            <button
              key={key}
              data-key={key}
              className={pane === key ? 'on' : ''}
              aria-pressed={pane === key}
              onClick={() => setPane(key)}
            >
              <span aria-hidden="true">{icon}</span>
              {label}
            </button>
          ))}
        </nav>
        <LyricList
          lines={project.lines}
          selectedId={selectedId}
          activeId={activeId}
          onSelect={setSelectedId}
          onUpdate={updateLine}
          onRemove={removeLine}
          onAdd={addLine}
          onPaste={openPaste}
          onSeekTo={seek}
          onGenerateWords={generateWords}
          onToggleRow={toggleRow}
        />

        <div className="panel center">
          <Preview
            project={project}
            background={background}
            engine={engine}
            hasLines={project.lines.length > 0}
          />
          <Transport
            now={now}
            duration={engine.duration}
            playing={playing}
            volume={volume}
            audioName={audioName}
            onToggle={togglePlay}
            onStop={() => {
              engine.pause();
              engine.seek(0);
              setNow(0);
              setPlaying(false);
            }}
            onSeek={seek}
            onVolume={setVol}
          />
          {/* Phone only: the big round tap button, like the reference app. */}
          <button
            className="tap-bubble"
            onClick={() => {
              if (tapMode === 'off') setTapMode('line');
              else tap();
            }}
          >
            <span>{t('Tap to the beat')}</span>
            <small>{tapMode === 'off' ? t('turn on') : tapMode === 'line' ? t('Line tap') : t('Word tap')}</small>
          </button>
        </div>

        <Inspector project={project} onStyle={updateStyle} onMuteChannel={toggleMidiMute} />
      </div>

      <Timeline
        project={project}
        engine={engine}
        selectedId={selectedId}
        onSelect={setSelectedId}
        onUpdateLine={updateLine}
        onSeek={seek}
        tapMode={tapMode}
        onTapMode={setTapMode}
        onTap={tap}
        onAutoDistribute={autoDistribute}
        onGenerateWords={generateWords}
        onMidiChannel={setMidiChannel}
        onEditWord={(lineId, wordIndex) => setWordEdit({ lineId, wordIndex })}
        onUpdateParts={(parts) =>
          setProject((p) => (p.songInfo ? { ...p, songInfo: { ...p.songInfo, parts } } : p))
        }
      />

      <nav className="mobile-tabs" aria-label="Editor panels">
        {([
          ['lyrics', 'Lyrics', '☰'],
          ['preview', 'Preview', '▶'],
          ['style', 'Style', '🎨'],
          ['timeline', 'Timeline', '⏱'],
        ] as const).map(([key, label, icon]) => (
          <button
            key={key}
            className={pane === key ? 'on' : ''}
            aria-pressed={pane === key}
            onClick={() => setPane(key)}
          >
            <span aria-hidden="true">{icon}</span>
            {label}
          </button>
        ))}
      </nav>
        </>
      )}

      {/* hidden file inputs */}
      <input
        ref={audioInput}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.ogg,.flac,.aac"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onAudioChosen(f);
          e.target.value = '';
        }}
      />
      <input
        ref={imageInput}
        type="file"
        accept="image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onBackgroundChosen(f, 'image');
          e.target.value = '';
        }}
      />
      <input
        ref={videoInput}
        type="file"
        accept="video/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onBackgroundChosen(f, 'video');
          e.target.value = '';
        }}
      />
      <input
        ref={lyricInput}
        type="file"
        accept=".srt,.lrc,.krc,.kas,.ttml,.xml,.dfxp,.txt,.mid,.midi,.kar,text/plain,audio/midi"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void onLyricsChosen(f);
          e.target.value = '';
        }}
      />
      <input
        ref={projectInput}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void openProject(f);
          e.target.value = '';
        }}
      />

      {midiImport && (
        <Dialog
          title={`Import ${midiImport.fileName}`}
          width={580}
          onClose={() => setMidiImport(null)}
          footer={
            <>
              <button onClick={() => setMidiImport(null)}>Cancel</button>
              <button className="primary" onClick={applyMidiImport}>
                Import
              </button>
            </>
          }
        >
          <div className="muted">
            {midiImport.song.notes.length} notes · {midiImport.song.channels.length} channel
            {midiImport.song.channels.length === 1 ? '' : 's'} · {midiImport.song.lyrics.length} lyric
            events · {Math.round(midiImport.song.duration)}s
          </div>
          <div className="muted">
            Pick the channel that carries the vocal melody. Its notes are drawn over the waveform so you
            can line the song up with it; you can change the channel under the timeline at any time.
          </div>
          {midiImport.song.channels.length ? (
            <div className="row">
              {midiImport.song.channels.map((c) => (
                <label className="chk" key={c.channel}>
                  <input
                    type="radio"
                    name="midi-channel"
                    checked={midiImport.channel === c.channel}
                    onChange={() => setMidiImport({ ...midiImport, channel: c.channel })}
                  />
                  {`Ch ${c.channel + 1} · ${channelInstrument(c)} (${c.notes} notes)`}
                </label>
              ))}
            </div>
          ) : (
            <div className="muted">This file has no notes, only text.</div>
          )}
          <label className="chk">
            <input
              type="checkbox"
              checked={midiImport.withLyrics}
              disabled={!midiImport.lines.length}
              onChange={(e) => setMidiImport({ ...midiImport, withLyrics: e.target.checked })}
            />
            {midiImport.lines.length
              ? `Import the lyrics inside the file — ${midiImport.lines.length} lines, long lines wrapped automatically`
              : 'This file has no lyrics inside it'}
          </label>
          {midiImport.lines.length > 0 && (
            <div className="muted">
              First line: <b>{midiImport.lines[0].text}</b>
            </div>
          )}
          <div className="muted">
            A MIDI file never plays by itself: it only draws the melody and holds the lyrics. The sound has to
            come from an audio file — the desktop build can render one with a MIDI soundfont.
          </div>
          {midiImport.song.notes.length > 0 && (
            <label className="chk">
              <input
                type="checkbox"
                checked={midiImport.renderAudio}
                disabled={!soundfontBridgeAvailable()}
                onChange={(e) => setMidiImport({ ...midiImport, renderAudio: e.target.checked })}
              />
              {soundfontBridgeAvailable()
                ? 'Render an audio track from the soundfont and load it as the audio file'
                : 'Soundfont render is only available in the desktop app'}
            </label>
          )}
          {midiImport.song.notes.length > 0 && soundfontBridgeAvailable() && (
            <div className="row">
              <div className="muted">
                Soundfont: <b>{soundfontName || 'Windows gm.dls'}</b>
              </div>
              <button type="button" className="mini" onClick={chooseMidiSoundfont}>
                Choose .sf2 / .dls…
              </button>
              <button type="button" className="mini" onClick={useWindowsSoundfont}>
                Use Windows gm.dls
              </button>
            </div>
          )}
        </Dialog>
      )}

      {pasteOpen && (
        <Dialog
          title="Paste lyrics"
          onClose={() => setPasteOpen(false)}
          footer={
            <>
              <button onClick={() => setPasteOpen(false)}>Cancel</button>
              <button className="primary" onClick={applyPaste}>
                Import
              </button>
            </>
          }
        >
          <div className="muted">One lyric line per row. Timing is generated automatically.</div>
          <textarea
            autoFocus
            value={pasteText}
            onChange={(e) => setPasteText(e.target.value)}
            placeholder={'Line one\nLine two\nLine three'}
            spellCheck={false}
          />
          <div className="row">
            <label className="chk">
              <input type="checkbox" checked={pasteSpread} onChange={(e) => setPasteSpread(e.target.checked)} />
              Spread across the audio
            </label>
            <label className="chk">
              <input type="checkbox" checked={pasteAppend} onChange={(e) => setPasteAppend(e.target.checked)} />
              Append to existing lines
            </label>
          </div>
        </Dialog>
      )}

      {aboutOpen && (
        <Dialog
          title="Karaoke Studio"
          onClose={() => setAboutOpen(false)}
          footer={
            <button className="primary" onClick={() => setAboutOpen(false)}>
              Close
            </button>
          }
        >
          <div className="muted">
            A desktop karaoke subtitle maker: import audio, images and video, time lyrics by hand or
            by tap sync, then render a video or export SRT / LRC / TTML.
          </div>
          <div className="muted">
            <b>Shortcuts</b>
            <br />
            <kbd>Space</kbd> play / pause · <kbd>Enter</kbd> tap sync · <kbd>←</kbd>/<kbd>→</kbd> seek 1s
            (<kbd>Shift</kbd> = 5s) · <kbd>Del</kbd> delete line · <kbd>Ctrl</kbd>+<kbd>S</kbd> save project
            <br />
            <kbd>Wheel</kbd> zoom timeline · drag lyric blocks to retime, drag their edges to trim.
          </div>
          <div className="muted">Version 1.0.7 — offline, no upload: audio and video never leave this machine.</div>
        </Dialog>
      )}

      {ytOpen && (
        <YouTubeDialog
          onClose={() => setYtOpen(false)}
          onUseAudio={(file) => {
            if (!settleDraft()) return;
            setYtOpen(false);
            setWelcome(false);
            void onAudioChosen(file);
          }}
          onUseVideo={(file) => {
            if (!settleDraft()) return;
            setYtOpen(false);
            setWelcome(false);
            void onBackgroundChosen(file, 'video');
          }}
        />
      )}

      {songInfoOpen && (
        <SongInfoDialog
          projectTitle={project.title}
          info={project.songInfo}
          duration={engine.duration}
          onSave={applySongInfo}
          onClose={() => setSongInfoOpen(false)}
        />
      )}

      {wordEdit &&
        (() => {
          const line = project.lines.find((l) => l.id === wordEdit.lineId);
          const word = line?.words[wordEdit.wordIndex];
          if (!line || !word) return null;
          return (
            <WordEditDialog
              key={`${wordEdit.lineId}:${wordEdit.wordIndex}`}
              lineText={line.text}
              value={word.text}
              onSave={(text) => applyWordEdit(line.id, wordEdit.wordIndex, text)}
              onClose={() => setWordEdit(null)}
            />
          );
        })()}

      {settingsOpen && (
        <SettingsDialog
          project={project}
          settings={settings}
          onSettings={applySettings}
          soundfontName={soundfontName}
          soundfontAvailable={soundfontBridgeAvailable()}
          onChooseSoundfont={() => void chooseMidiSoundfont()}
          onUseWindowsSoundfont={() => void useWindowsSoundfont()}
          onClose={() => setSettingsOpen(false)}
        />
      )}

      {stemOpen && (
        <StemDialog
          audio={audioDataRef.current}
          audioName={audioName}
          onClose={() => setStemOpen(false)}
          onUse={(file) => {
            if (!settleDraft()) return;
            setStemOpen(false);
            setWelcome(false);
            void onAudioChosen(file);
          }}
        />
      )}

      {exportStage !== 'closed' && (
        <ExportVideoDialog
          stage={exportStage}
          progress={exportProgress}
          offline={ffmpegRender}
          aspect={project.style.width / project.style.height}
          onStart={(choice) => void startExport(choice)}
          onCancel={() => {
            cancelRef.current.cancelled = true;
          }}
          onClose={() => setExportStage('closed')}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
      {busyLabel && <div className="toast">{busyLabel}</div>}
    </div>
  );
}
