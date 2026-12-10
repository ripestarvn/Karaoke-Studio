import type {
  Align,
  FillMode,
  KasJson,
  KasTemplate,
  Line,
  LineTransition,
  LyricRow,
  Project,
  RowLayout,
  Style,
  Word,
} from '../types';
import { alignWords, distributeWords } from './parsers';
import { uid } from './utils';

/**
 * KAS — the project format of Sayatoo KaraTitleMaker2 (and the one its sibling
 * tools open). It is JSON text stored as UTF-16LE with a BOM: `lyrics.modules`
 * holds the effect modules by GUID, `lyrics.rows` the timed lyrics, and
 * `lyrics.style` the global look. Times are milliseconds.
 *
 * The five module GUIDs below are what every file we inspected references; they
 * must be written back unchanged or Sayatoo cannot bind its effects.
 */
export const KAS_GUID = {
  /** Text fill (this module carries the *sung* gradient, i.e. our highlight). */
  fill: '{4DF19916-12CA-4d76-869B-D623F2F47D28}',
  /** Signal lights / lit dots above each syllable. */
  signals: '{6B3FB3FE-0930-477d-9D69-97AA5F98258D}',
  /** Wipe mask (horz / vert / …). */
  mask: '{BF8D7EA1-A98B-47E8-A483-E69CA9F97707}',
  /** Zoom line transition. */
  zoom: '{C9B6069D-D634-4910-BC69-5C2C8DEB719E}',
  /** Cross-fade line transition (Sayatoo's default). */
  crossfade: '{DF05E056-A1FE-43a4-8C8A-5E6B5395DF0D}',
} as const;

const ALIGN_CODES: Record<Align, number> = { left: 0, center: 1, right: 2 };
const FILL_CODES: Record<FillMode, number> = { solid: 0, linear: 1, radial: 2 };

/**
 * Sayatoo has no Roll GUID among the modules we could inspect, so Roll is
 * written as its default cross-fade instead of inventing an identifier.
 */
const TRANSITION_GUID: Record<LineTransition, string> = {
  none: KAS_GUID.crossfade,
  fade: KAS_GUID.crossfade,
  zoom: KAS_GUID.zoom,
  roll: KAS_GUID.crossfade,
};

type Dict = Record<string, any>;

export interface KasParseResult {
  lines: Line[];
  /** Style values found in the file; merge over the current style. */
  style: Partial<Style>;
  /** The file's modules / unknown settings, kept for a faithful export. */
  kas: KasTemplate;
}

/* ------------------------------------------------------------ utf-16 codec */

/** Decode a .kas byte buffer: UTF-16LE with BOM, with UTF-8 / UTF-16BE fallbacks. */
export function decodeKasBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/** Encode text the way Sayatoo writes it: BOM + UTF-16LE code units. */
export function encodeKasText(text: string): ArrayBuffer {
  const buffer = new ArrayBuffer(2 + text.length * 2);
  const view = new DataView(buffer);
  view.setUint8(0, 0xff);
  view.setUint8(1, 0xfe);
  for (let i = 0; i < text.length; i++) {
    view.setUint16(2 + i * 2, text.charCodeAt(i), true);
  }
  return buffer;
}

/* ----------------------------------------------------------------- helpers */

const num = (value: unknown, fallback: number): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) ? n : fallback;
};

const str = (value: unknown, fallback: string): string =>
  typeof value === 'string' && value.trim() ? value : fallback;

/** KAS colours are unsigned 32-bit ARGB (0xFF0000FF = blue). */
export function hexToKasColor(hex: string): number {
  const m = hex.trim().match(/^#?([0-9a-f]{6})([0-9a-f]{2})?$/i);
  if (!m) return 0xffffffff;
  const rgb = parseInt(m[1], 16);
  const alpha = m[2] ? parseInt(m[2], 16) : 0xff;
  return ((alpha << 24) | rgb) >>> 0;
}

export function kasColorToHex(value: unknown, fallback = '#ffffff'): string {
  const n = num(value, NaN);
  if (!Number.isFinite(n)) return fallback;
  return `#${((n >>> 0) & 0xffffff).toString(16).padStart(6, '0')}`;
}

function colorList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .map((stop) => kasColorToHex((stop as Dict)?.color, ''))
    .filter((hex): hex is string => hex !== '');
}

function colorPositions(list: unknown): number[] {
  if (!Array.isArray(list)) return [];
  return list.map((stop, i) => num((stop as Dict)?.pos, i === 0 ? 0.2 : 0.8));
}

const alignFromCode = (value: unknown): Align => {
  const code = num(value, 0);
  return code === 2 ? 'right' : code === 1 ? 'center' : 'left';
};

const fillFromCode = (value: unknown): FillMode => {
  const code = num(value, 0);
  return code === 2 ? 'radial' : code === 1 ? 'linear' : 'solid';
};

/** Row X in KAS is an offset: left edge, centre offset, or right edge offset. */
function offsetToX(align: Align, offset: number, width: number): number {
  if (align === 'right') return Math.round(width + offset);
  if (align === 'center') return Math.round(width / 2 + offset);
  return Math.round(offset);
}

function xToOffset(align: Align, x: number, width: number): number {
  if (align === 'right') return Math.round(x - width);
  if (align === 'center') return Math.round(x - width / 2);
  return Math.round(x);
}

const round = (n: number, digits = 2): number => {
  const f = 10 ** digits;
  return Math.round(n * f) / f;
};

/* ------------------------------------------------------------------- read */

export function parseKAS(text: string): KasParseResult {
  let doc: Dict;
  try {
    doc = JSON.parse(text.replace(/^\uFEFF/, '').trim()) as Dict;
  } catch {
    throw new Error('Not a .kas file');
  }
  const lyrics = doc?.lyrics as Dict | undefined;
  if (!lyrics || !Array.isArray(lyrics.rows)) throw new Error('Not a KaraTitleMaker2 .kas project');

  const modules = (Array.isArray(lyrics.modules) ? lyrics.modules : []) as Dict[];
  const styleDump = (lyrics.style && typeof lyrics.style === 'object' ? lyrics.style : {}) as Dict;
  const fillModule = (modules.find((m) => m?.guid === KAS_GUID.fill)?.style ?? {}) as Dict;

  const width = num(styleDump['screen.width'], 1920);
  const height = num(styleDump['screen.height'], 1080);
  const fontSize = Math.max(8, num(styleDump['font.size'], 64));

  const row1Align = alignFromCode(styleDump['layout.row1.align']);
  const row2Align = alignFromCode(styleDump['layout.row2.align']);
  const row1: RowLayout = {
    align: row1Align,
    x: offsetToX(row1Align, num(styleDump['layout.row1.offset.x'], 0), width),
    y: Math.round(num(styleDump['layout.row1.offset.y'], 780)),
  };
  const row2: RowLayout = {
    align: row2Align,
    x: offsetToX(row2Align, num(styleDump['layout.row2.offset.x'], 0), width),
    y: Math.round(num(styleDump['layout.row2.offset.y'], row1.y + fontSize * 1.5)),
  };

  // The style block fills the unsung text, the Fill module the sung (lit) text.
  const baseColors = colorList(styleDump['font.fill.color']);
  const litColors = colorList(fillModule['font.fill.color']);
  const strokeColors = colorList(styleDump['font.stroke.color']);
  const shadowColors = colorList(styleDump['font.shadow.color']);

  const shadowDistance = num(styleDump['font.shadow.distance'], 0);
  const shadowAngle = num(styleDump['font.shadow.angle'], 45);
  const shadowRad = (shadowAngle * Math.PI) / 180;

  const transitionGuid = (styleDump['transition.instance'] as Dict[] | undefined)?.[0]?.guid;
  const transitionOn = num(styleDump['transition'], 0) !== 0;
  const transition: LineTransition = !transitionOn
    ? 'none'
    : typeof transitionGuid === 'string' &&
      transitionGuid.toUpperCase() === KAS_GUID.zoom.toUpperCase()
    ? 'zoom'
    : 'fade';

  const baseFill = fillFromCode(styleDump['font.fill.mode'] ?? fillModule['font.fill.mode']);
  const highlightFill = fillFromCode(fillModule['font.fill.mode']);

  const style: Partial<Style> = {
    width,
    height,
    fontFamily: str(styleDump['font.name'], 'Segoe UI'),
    fontSize,
    baseColor: baseColors[0] ?? '#ffffff',
    baseColor2: baseColors[1] ?? baseColors[0] ?? '#7fb2ff',
    baseFill,
    highlightColor: litColors[0] ?? '#2f7bff',
    highlightColor2: litColors[1] ?? litColors[0] ?? '#8fd0ff',
    highlightFill,
    gradientAngle: num(styleDump['font.fill.angle'] ?? fillModule['font.fill.angle'], 0),
    strokeEnabled: num(styleDump['font.stroke'], 0) !== 0,
    strokeColor: strokeColors[0] ?? '#000000',
    strokeWidth: num(styleDump['font.stroke.width'], 3),
    shadowEnabled: num(styleDump['font.shadow'], 0) !== 0,
    shadowColor: shadowColors[0] ?? '#000000',
    shadowBlur: shadowDistance,
    shadowOffsetX: round(Math.cos(shadowRad) * shadowDistance),
    shadowOffsetY: round(Math.sin(shadowRad) * shadowDistance),
    align: row1.align,
    posX: row1.x,
    posY: row1.y,
    lineGap: round((row2.y - row1.y) / fontSize, 3) || 1.5,
    rows: [{ ...row1 }, { ...row2 }],
    fadeIn: num(styleDump['time.step_in'], 150),
    fadeOut: num(styleDump['time.step_out'], 150),
    transition,
  };

  // layout.mode 0 is Sayatoo's single-line layout; any other value lets the
  // successive lines alternate between the two rows.
  const alternating = num(styleDump['layout.mode'], 1) !== 0;

  const rows = lyrics.rows as Dict[];
  const lines: Line[] = [];
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const startMs = Math.max(0, Math.round(num(row?.start_time, 0)));
    const elements = (Array.isArray(row?.lyric?.element) ? row.lyric.element : []) as Dict[];

    const words: Word[] = [];
    let raw = '';
    for (const el of elements) {
      if (typeof el?.words === 'string') {
        const label = el.words;
        raw += label;
        // Empty timed elements are pauses, not syllables: keeping them would
        // draw an empty box on the word track.
        if (!label.trim()) continue;
        const offset = num(el.offset_time, 0);
        const duration = Math.max(0, num(el.duration, 0));
        words.push({
          text: label,
          start: (startMs + offset) / 1000,
          end: (startMs + offset + duration) / 1000,
        });
      } else if (typeof el?.string === 'string') {
        raw += el.string;
      }
    }

    const lineText = raw.replace(/\s+/g, ' ').trim();
    if (!lineText) continue;

    const start = startMs / 1000;
    const lastWordEnd = words.reduce((max, w) => Math.max(max, w.end), 0);
    const line: Line = {
      id: uid(),
      start,
      end: Math.max(start + 0.2, lastWordEnd),
      text: lineText,
      words,
      row: (alternating ? lines.length % 2 : 0) as LyricRow,
    };
    if (row?.use_signal_light === true) line.signalLight = true;
    lines.push(line);
  }

  const kas: KasTemplate = {
    modules: modules as KasJson[],
    style: styleDump as KasJson as KasTemplate['style'],
    program_setting: (doc.program_setting ?? null) as KasJson,
    project_setting: (doc.project_setting && typeof doc.project_setting === 'object'
      ? doc.project_setting
      : {}) as KasTemplate['project_setting'],
  };

  return { lines, style, kas };
}

/* ------------------------------------------------------------------ write */

function writeColorList(target: Dict, key: string, colors: string[]): void {
  const existing = Array.isArray(target[key]) ? (target[key] as Dict[]) : null;
  if (existing && existing.length) {
    // Keep the stop count and positions Sayatoo wrote; only replace the colours
    // we can actually model (the extra stops stay untouched).
    existing.forEach((stop, i) => {
      if (i < colors.length && stop && typeof stop === 'object') stop.color = hexToKasColor(colors[i]);
    });
    return;
  }
  const count = Math.max(1, colors.length);
  const positions = colorPositions(target[key]);
  target[key] = Array.from({ length: count }, (_, i) => ({
    color: hexToKasColor(colors[i] ?? colors[colors.length - 1] ?? '#ffffff'),
    pos: positions[i] ?? (count <= 1 ? 0 : i === 0 ? 0.2 : 0.8),
  }));
}

function freshStyle(style: Style, rows: [RowLayout, RowLayout]): Dict {
  return {
    background: 1,
    effects: 1,
    'effects.instance': [{ enabled: 1, guid: KAS_GUID.fill, index: 0 }],
    'font.aspect': 1.0,
    'font.fill': 1,
    'font.fill.angle': style.gradientAngle,
    'font.fill.color': [],
    'font.fill.mode': FILL_CODES[style.baseFill],
    'font.name': style.fontFamily,
    'font.scale': 1.0,
    'font.shadow': style.shadowEnabled ? 1 : 0,
    'font.shadow.angle': 45.0,
    'font.shadow.color': [],
    'font.shadow.distance': style.shadowBlur,
    'font.size': style.fontSize,
    'font.stroke': style.strokeEnabled ? 1 : 0,
    'font.stroke.color': [],
    'font.stroke.mode': 0,
    'font.stroke.width': style.strokeWidth,
    'layout.mode': 1,
    'layout.right_to_left': 0,
    'layout.row.align': ALIGN_CODES[style.align],
    'layout.row.offset.y': rows[1].y,
    'layout.row1.align': ALIGN_CODES[rows[0].align],
    'layout.row1.offset.x': xToOffset(rows[0].align, rows[0].x, style.width),
    'layout.row1.offset.y': rows[0].y,
    'layout.row2.align': ALIGN_CODES[rows[1].align],
    'layout.row2.offset.x': xToOffset(rows[1].align, rows[1].x, style.width),
    'layout.row2.offset.y': rows[1].y,
    'screen.framerate': '25/1',
    'screen.height': style.height,
    'screen.par': '1:1',
    'screen.preset': '',
    'screen.width': style.width,
    signals: 1,
    'signals.duration': 4000.0,
    'signals.instance': [{ enabled: 1, guid: KAS_GUID.signals, index: 0 }],
    'time.step_in': style.fadeIn,
    'time.step_out': style.fadeOut,
    transition: 1,
    'transition.duration': 300.0,
    'transition.instance': [],
  };
}

function defaultModules(style: Style): Dict[] {
  return [
    {
      guid: KAS_GUID.fill,
      index: 0,
      style: {
        'font.fill': 1,
        'font.fill.angle': style.gradientAngle,
        'font.fill.color': [],
        'font.fill.mode': FILL_CODES[style.highlightFill],
        'font.stroke': 1,
        'font.stroke.angle': 0.0,
        'font.stroke.color': [],
        'font.stroke.mode': 0,
        'font.stroke.width': 2.0,
      },
    },
    {
      guid: KAS_GUID.signals,
      index: 0,
      style: {
        'lit.edge_brightness': 0.6,
        'lit.fill.color': [{ color: hexToKasColor('#ff0000'), pos: 0.0 }],
        'lit.number': 4,
        'lit.offset.x': 0.0,
        'lit.offset.y': -24.0,
        'lit.size': 32.0,
        'lit.stroke.color': [{ color: hexToKasColor('#ffffff'), pos: 0.0 }],
        'lit.stroke.width': 2.0,
        'lit.style': 0,
        'lit.tracking': 0.0,
        'lit1.fill.color': [{ color: hexToKasColor('#0000ff'), pos: 0.0 }],
        'lit2.fill.color': [{ color: hexToKasColor('#00ffff'), pos: 0.0 }],
        'lit3.fill.color': [{ color: hexToKasColor('#00ff00'), pos: 0.0 }],
      },
    },
    {
      guid: KAS_GUID.mask,
      index: 0,
      style: {
        'mask.bmp_data': '',
        'mask.bmp_height': 0,
        'mask.bmp_width': 0,
        'mask.name': 'horz',
        'mask.reverse': 0,
        'mask.threshold': 1.0,
      },
    },
    { guid: KAS_GUID.zoom, index: 0, style: { 'zoom.interval': 0.5 } },
    {
      guid: KAS_GUID.crossfade,
      index: 0,
      style: { 'crossfade.blur.bluriness': 0.0, 'crossfade.blur.dimensions': 0, 'crossfade.tracking': 0.0 },
    },
  ];
}

/**
 * One lyric line as a KAS row. Sayatoo writes the text between syllables as
 * plain `{"string": " "}` elements that carry no timing, so they draw no box on
 * the word track. Keeping the space inside the syllable text instead makes
 * Sayatoo trim it and the syllables stick together.
 */
function lineToKasRow(line: Line): Dict {
  const startMs = Math.max(0, Math.round(line.start * 1000));
  const words = line.words.length ? line.words : distributeWords(line.text, line.start, line.end);
  const pairs = words
    .map((word) => ({ word, label: word.text.replace(/\s+/g, ' ').trim() }))
    .filter((p) => p.label !== '');
  const elements: Dict[] = [];

  /** Untimed text between syllables (spaces, punctuation): Sayatoo style. */
  const pushString = (text: string) => {
    if (!text) return;
    elements.push({ string: text });
  };

  const push = (text: string, from: number, to: number) => {
    const offset = Math.max(0, Math.round((from - line.start) * 1000));
    const duration = Math.max(1, Math.round((to - from) * 1000));
    const element: Dict = { duration, words: text };
    if (offset > 0) element.offset_time = offset;
    elements.push(element);
  };

  const walk = alignWords(
    line.text,
    pairs.map((p) => p.label),
  );
  if (!walk) {
    // The text no longer matches the syllables: keep the words apart with spaces.
    pairs.forEach(({ word, label }, i) => {
      const from = Number.isFinite(word.start) ? word.start : line.start;
      const to = Math.max(from + 0.01, Number.isFinite(word.end) ? word.end : from + 0.2);
      if (i > 0) pushString(' ');
      push(label, from, to);
    });
  } else {
    pairs.forEach(({ word, label }, i) => {
      const from = Number.isFinite(word.start) ? word.start : line.start;
      const to = Math.max(from + 0.01, Number.isFinite(word.end) ? word.end : from + 0.2);
      pushString(walk.gaps[i]);
      push(label, from, to);
    });
    pushString(walk.tail);
  }

  const row: Dict = { lyric: { element: elements }, start_time: startMs };
  if (line.signalLight) row.use_signal_light = true;
  return row;
}

export function toKAS(lines: Line[], project: Project): string {
  const style = project.style;
  const tpl = project.kas;
  const items = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.start - b.start);

  const fallbackRows: [RowLayout, RowLayout] = [
    { align: style.align, x: style.posX, y: style.posY },
    {
      align: style.align,
      x: style.posX,
      y: style.posY + style.fontSize * style.lineGap,
    },
  ];
  const rowsLayout: [RowLayout, RowLayout] = style.rows
    ? [{ ...style.rows[0] }, { ...style.rows[1] }]
    : fallbackRows;

  const styleOut: Dict = tpl
    ? (JSON.parse(JSON.stringify(tpl.style)) as Dict)
    : freshStyle(style, rowsLayout);

  // Imported files keep their exact key set; a key Sayatoo did not write is not invented.
  const canWrite = (key: string): boolean => !tpl || key in styleOut;
  const set = (key: string, value: unknown): void => {
    if (canWrite(key)) styleOut[key] = value;
  };
  const setColors = (key: string, colors: string[]): void => {
    if (canWrite(key)) writeColorList(styleOut, key, colors);
  };

  set('screen.width', style.width);
  set('screen.height', style.height);
  set('font.name', style.fontFamily);
  set('font.size', style.fontSize);

  set('font.fill', 1);
  set('font.fill.mode', FILL_CODES[style.baseFill]);
  setColors('font.fill.color', [style.baseColor, style.baseColor2]);
  set('font.fill.angle', style.gradientAngle);

  set('font.stroke', style.strokeEnabled ? 1 : 0);
  set('font.stroke.width', style.strokeWidth);
  setColors('font.stroke.color', [style.strokeColor]);

  set('font.shadow', style.shadowEnabled ? 1 : 0);
  set('font.shadow.distance', style.shadowBlur);
  set(
    'font.shadow.angle',
    style.shadowOffsetX || style.shadowOffsetY
      ? round((Math.atan2(style.shadowOffsetY, style.shadowOffsetX) * 180) / Math.PI, 1)
      : 45,
  );
  setColors('font.shadow.color', [style.shadowColor]);

  set('time.step_in', style.fadeIn);
  set('time.step_out', style.fadeOut);

  const transitionGuid = TRANSITION_GUID[style.transition];
  const transitionOn = style.transition === 'none' ? 0 : 1;
  if (canWrite('transition.instance')) {
    const instance = styleOut['transition.instance'];
    if (Array.isArray(instance) && instance.length && instance[0] && typeof instance[0] === 'object') {
      instance[0].guid = transitionGuid;
      instance[0].index = num(instance[0].index, 0);
      instance[0].enabled = transitionOn ? num(instance[0].enabled, 1) || 1 : 0;
    } else {
      styleOut['transition.instance'] = [{ enabled: transitionOn, guid: transitionGuid, index: 0 }];
    }
  }
  if (canWrite('transition')) {
    styleOut['transition'] = typeof styleOut['transition'] === 'boolean' ? transitionOn === 1 : transitionOn;
  }

  // Keep the mode the imported file uses: overriding a two-line project with a
  // single-line mode is what collapsed every lyric onto the first line.
  set('layout.row1.align', ALIGN_CODES[rowsLayout[0].align]);
  set('layout.row1.offset.x', xToOffset(rowsLayout[0].align, rowsLayout[0].x, style.width));
  set('layout.row1.offset.y', rowsLayout[0].y);
  set('layout.row2.align', ALIGN_CODES[rowsLayout[1].align]);
  set('layout.row2.offset.x', xToOffset(rowsLayout[1].align, rowsLayout[1].x, style.width));
  set('layout.row2.offset.y', rowsLayout[1].y);

  const modules: Dict[] = tpl
    ? (JSON.parse(JSON.stringify(tpl.modules)) as Dict[])
    : defaultModules(style);
  const fillModule = modules.find((m) => m?.guid === KAS_GUID.fill) as Dict | undefined;
  if (fillModule) {
    const moduleStyle = (fillModule.style ?? (fillModule.style = {})) as Dict;
    // The Fill module draws the sung text, so it takes the karaoke gradient.
    writeColorList(moduleStyle, 'font.fill.color', [style.highlightColor, style.highlightColor2]);
    moduleStyle['font.fill.mode'] = FILL_CODES[style.highlightFill];
    moduleStyle['font.fill.angle'] = style.gradientAngle;
  }

  const rowsOut = items.map(lineToKasRow);
  const totalMs = Math.round(Math.max(0, ...items.map((l) => l.end)) * 1000);
  const projectSetting: Dict = tpl
    ? (JSON.parse(JSON.stringify(tpl.project_setting ?? {})) as Dict)
    : { duration: totalMs, media_file: '' };
  if (!('duration' in projectSetting)) projectSetting.duration = totalMs;
  if (!('media_file' in projectSetting)) projectSetting.media_file = '';

  const doc = {
    lyrics: { modules, rows: rowsOut, style: styleOut },
    program_setting: tpl?.program_setting ?? null,
    project_setting: projectSetting,
  };
  return JSON.stringify(doc, null, 3) + '\n';
}
