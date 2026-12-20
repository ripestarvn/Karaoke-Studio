export type Align = 'left' | 'center' | 'right';
export type KaraokeMode = 'sweep' | 'word' | 'none';
/** Text fill: Sayatoo's Solid / Linear Gradient / Radial Gradient. */
export type FillMode = 'solid' | 'linear' | 'radial';
/** How a lyric line appears and disappears. */
export type LineTransition = 'none' | 'fade' | 'roll' | 'zoom';

/** The MIDI picture a project draws, if any. */
export type MidiView = 'off' | 'channels' | 'pianoRoll';

/** A timed word / syllable inside a lyric line. */
export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Which of the two lyric rows a line is drawn on (0 = first row, 1 = second row). */
export type LyricRow = 0 | 1;

/** One lyric line. Times are in seconds. */
export interface Line {
  id: string;
  start: number;
  end: number;
  text: string;
  words: Word[];
  /** Two rows let overlapping vocals (a second singer, a harmony) show at once. */
  row?: LyricRow;
  /** Sayatoo's per-line "signal light" flag, kept so a .kas round trip is exact. */
  signalLight?: boolean;
}

export const rowOf = (line: Line): LyricRow => (line.row === 1 ? 1 : 0);

/** Independent placement for one of the two lyric rows. */
export interface RowLayout {
  align: Align;
  /** Anchor X in project pixels (center for "center", edge for left/right). */
  x: number;
  /** Vertical center of this row in project pixels. */
  y: number;
  /** Singer name for this row; carried into subtitle exports. */
  label?: string;
  /** Per-singer colours: when set they override the shared Style for this row only. */
  baseColor?: string;
  baseColor2?: string;
  highlightColor?: string;
  highlightColor2?: string;
}

export interface Style {
  width: number;
  height: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  baseColor: string;
  highlightColor: string;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  shadowOffsetX: number;
  shadowOffsetY: number;
  align: Align;
  /** Anchor X in project pixels (center for "center" align, edge otherwise). */
  posX: number;
  /** Vertical center of the first lyric row in project pixels. */
  posY: number;
  /** Distance between the first and the second row, as a multiple of font size. */
  lineGap: number;
  /** Per-row placement; when omitted both rows share align/posX/posY + lineGap. */
  rows?: [RowLayout, RowLayout];
  showNext: boolean;
  nextScale: number;
  nextOpacity: number;
  fadeIn: number;
  fadeOut: number;
  karaokeMode: KaraokeMode;
  /** 0..1 black overlay over the background media. */
  bgDim: number;
  /** Extra pixels between glyphs (Sayatoo's "Tracking"). */
  tracking: number;
  /** Lyrics appear this many ms later than their timing (Sayatoo's "Delay Time"). */
  delay: number;
  /** Fill of the unsung text. */
  baseFill: FillMode;
  /** Second colour of the base gradient. */
  baseColor2: string;
  /** Fill of the already sung text. */
  highlightFill: FillMode;
  /** Second colour of the karaoke gradient. */
  highlightColor2: string;
  /** Gradient direction in degrees, 0 = left to right. */
  gradientAngle: number;
  /** Entry / exit animation of a line. */
  transition: LineTransition;
  /** Colour of the canvas when there is no background media. */
  bgColor: string;
  /** Seconds a line appears before its first word is sung. */
  lineLeadIn: number;
  /** Seconds a finished line stays on screen, capped by the next line. */
  holdTime: number;
  /** Turn the fade in / fade out of lyrics on or off. */
  fadeEnabled: boolean;
  /** Draw the MIDI channel mixer card over the picture. */
  showMidiVisualizer: boolean;
  /**
   * Which MIDI picture to draw: the channel card, a piano roll, or nothing.
   * Projects saved before this field use showMidiVisualizer instead.
   */
  midiView?: MidiView;
  /** Piano roll frame, in project pixels. */
  midiRollX?: number;
  midiRollY?: number;
  midiRollW?: number;
  midiRollH?: number;
  /** 0..1 opacity of the piano roll. */
  midiRollOpacity?: number;
  /** Seconds of music the piano roll shows ahead of the playhead. */
  midiRollSeconds?: number;
  /** Draw the scrolling note guide for the vocal channel. */
  showNoteHighway: boolean;
  /** Also draw the channel card in the rendered picture (off = guide only). */
  midiVisInOutput?: boolean;
  /** Top left corner of the channel card, in project pixels. */
  midiVisX?: number;
  midiVisY?: number;
  /** Size of the channel card, 1 = the reference size. */
  midiVisScale?: number;
  /** Colour of the card title bar and the lit keys. */
  midiVisAccent?: string;
  /** 0..1 opacity of the channel card. */
  midiVisOpacity?: number;
  /** The pitch guide band, in project pixels. */
  guideX?: number;
  guideY?: number;
  guideW?: number;
  guideH?: number;
  /** Note colours of the pitch guide. */
  guideColor?: string;
  guideActiveColor?: string;
  /** 0..1 opacity of the pitch guide. */
  guideOpacity?: number;
}

/* --------------------------------------------------------------- Sayatoo .kas */

export type KasJson = string | number | boolean | null | KasJson[] | { [key: string]: KasJson };
export type KasSettings = { [key: string]: KasJson };

/**
 * Everything a .kas file carries that the editor does not model, kept verbatim so
 * exporting writes Sayatoo's five effect module GUIDs (and unknown settings) back
 * unchanged instead of inventing new ones.
 */
export interface KasTemplate {
  modules: KasJson[];
  style: KasSettings;
  program_setting?: KasJson;
  project_setting: KasSettings;
}

/* ------------------------------------------------------------------ MIDI */

export interface MidiNote {
  start: number;
  end: number;
  /** MIDI note number, 60 = middle C. */
  pitch: number;
  channel: number;
  /** Note-on velocity (0-127); used when the soundfont renders audio. */
  velocity?: number;
}

export interface MidiChannel {
  channel: number;
  /** Track name in the .mid file; often the song title, not the sound. */
  name: string;
  notes: number;
  program: number;
  /** General MIDI name of the program, e.g. "Fretless Bass". */
  instrument?: string;
}

/** Melody data kept from an imported .mid / .kar, drawn under the waveform. */
export interface ProjectMidi {
  fileName: string;
  /** Channel whose notes are drawn; the user can pick another. */
  channel: number;
  channels: MidiChannel[];
  notes: MidiNote[];
  /** First tempo, for the visualizer footer. */
  bpm?: number;
  /** Beats per bar from the time signature meta event. */
  beatsPerBar?: number;
  /** Channels silenced in the MIDI visualizer and the note guide. */
  muted?: number[];
}

/** One structure part on the song timeline: a tag image shown at its time. */
export interface StructurePart {
  id: string;
  /** Key of the tag image under public/tags (intro, verse, chorus…). */
  tag: string;
  start: number;
  end: number;
}

/** Song info card drawn at the start of the video, plus the structure track. */
export interface SongInfo {
  enabled: boolean;
  title: string;
  artist: string;
  producer: string;
  language: string;
  /** Cover art as a data URL; empty when there is none. */
  cover: string;
  /** Seconds the card starts to show (from the start of the video). */
  from: number;
  /** Seconds the card is gone. */
  to: number;
  /** Parts of the song; each part shows its tag in the bottom-left corner. */
  parts: StructurePart[];
}

export interface Project {
  version: number;
  title: string;
  lines: Line[];
  style: Style;
  /** Present when the project came from a Sayatoo .kas file. */
  kas?: KasTemplate;
  /** Present when a MIDI / KAR file was imported. */
  midi?: ProjectMidi;
  /** Song info card and structure tags. */
  songInfo?: SongInfo;
}

export interface BackgroundMedia {
  kind: 'none' | 'image' | 'video';
  name: string;
  url?: string;
  image?: HTMLImageElement | null;
  video?: HTMLVideoElement | null;
}

export const DEFAULT_STYLE: Style = {
  width: 1920,
  height: 1080,
  fontFamily: 'Segoe UI',
  fontSize: 64,
  fontWeight: 700,
  baseColor: '#ffffff',
  highlightColor: '#2f7bff',
  strokeEnabled: true,
  strokeColor: '#000000',
  strokeWidth: 3,
  shadowEnabled: true,
  shadowColor: '#000000',
  shadowBlur: 12,
  shadowOffsetX: 0,
  shadowOffsetY: 6,
  align: 'center',
  posX: 960,
  posY: 820,
  lineGap: 1.5,
  // Two clearly separated rows: first row hugs the left, second row the right.
  rows: [
    { align: 'left', x: 123, y: 780 },
    { align: 'right', x: 1797, y: 924 },
  ],
  showNext: true,
  nextScale: 0.7,
  nextOpacity: 0.55,
  fadeIn: 150,
  fadeOut: 150,
  karaokeMode: 'sweep',
  bgDim: 0.15,
  tracking: 0,
  delay: 0,
  baseFill: 'solid',
  baseColor2: '#7fb2ff',
  highlightFill: 'solid',
  highlightColor2: '#8fd0ff',
  gradientAngle: 0,
  transition: 'fade',
  bgColor: '#000000',
  lineLeadIn: 5,
  holdTime: 1.5,
  fadeEnabled: true,
  showMidiVisualizer: false,
  midiView: 'pianoRoll',
  midiRollX: 96,
  midiRollY: 32,
  midiRollW: 1728,
  midiRollH: 540,
  midiRollOpacity: 1,
  midiRollSeconds: 4,
  showNoteHighway: true,
  midiVisInOutput: false,
  midiVisX: 24,
  midiVisY: 24,
  midiVisScale: 1,
  midiVisAccent: '#8b0d13',
  midiVisOpacity: 1,
  guideX: 77,
  guideY: 43,
  guideW: 1766,
  guideH: 173,
  guideColor: '#ff3caa',
  guideActiveColor: '#ffd23c',
  guideOpacity: 1,
};

/**
 * Which MIDI picture to draw. The falling piano roll took the place of the
 * old channel card, so projects that still ask for the card get the roll.
 */
export function midiViewOf(style: Style): MidiView {
  if (style.midiView) return style.midiView === 'off' ? 'off' : 'pianoRoll';
  return style.showMidiVisualizer ? 'pianoRoll' : 'off';
}

export function createProject(): Project {
  return {
    version: 1,
    title: 'Untitled',
    lines: [],
    style: { ...DEFAULT_STYLE, rows: cloneRows(DEFAULT_STYLE.rows) },
  };
}

/** Copy the per-row layout so projects never share one mutable array. */
export function cloneRows(rows: Style['rows']): Style['rows'] {
  return rows ? [{ ...rows[0] }, { ...rows[1] }] : undefined;
}

/**
 * The style one lyric row draws with: the shared style, with that row's singer
 * colours layered on top. Untouched rows return the very same object.
 */
export function resolveRowStyle(style: Style, row: LyricRow): Style {
  const own = style.rows?.[row];
  if (!own) return style;
  if (!own.baseColor && !own.baseColor2 && !own.highlightColor && !own.highlightColor2) return style;
  return {
    ...style,
    baseColor: own.baseColor ?? style.baseColor,
    baseColor2: own.baseColor2 ?? style.baseColor2,
    highlightColor: own.highlightColor ?? style.highlightColor,
    highlightColor2: own.highlightColor2 ?? style.highlightColor2,
  };
}
