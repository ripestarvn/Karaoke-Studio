import { resolveRowStyle, rowOf, type Align, type Line, type LyricRow, type Project } from '../types';
import { arrangeRows, formatLrcTime, formatTimecode } from './utils';
import { alignWords, distributeWords } from './parsers';

const escXml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function toSRT(lines: Line[]): string {
  return lines
    .filter((l) => l.text.trim())
    .map((l, i) => `${i + 1}\n${formatTimecode(l.start)} --> ${formatTimecode(l.end)}\n${l.text}\n`)
    .join('\n');
}

export function toLRC(lines: Line[], project?: Project): string {
  const head: string[] = [];
  if (project?.title) head.push(`[ti:${project.title}]`);
  head.push('[by:Karaoke Studio]');
  const body = lines
    .filter((l) => l.text.trim())
    .map((l) => {
      if (l.words.length > 1) {
        const inner = l.words.map((w) => `<${formatLrcTime(w.start)}>${w.text}`).join('');
        return `[${formatLrcTime(l.start)}]${inner}`;
      }
      return `[${formatLrcTime(l.start)}]${l.text}`;
    });
  return [...head, ...body].join('\n') + '\n';
}

/**
 * KRC — the karaoke lyric format of Kugou (and the format Sayatoo imports via
 * its ioKRC module). One line is `[start,duration]` in milliseconds followed by
 * one `<offset,duration,0>syllable` block per syllable, offsets relative to the
 * line start.
 */
export function toKRC(lines: Line[], project: Project): string {
  const items = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.start - b.start);
  const total = Math.round(Math.max(0, ...items.map((l) => l.end)) * 1000);
  const head = [
    `[ti:${project.title || 'Karaoke'}]`,
    '[ar:]',
    '[al:]',
    '[by:Karaoke Studio]',
    '[offset:0]',
    '[language:0]',
    `[total:${total}]`,
  ];
  const body = items.map((l) => {
    const start = Math.max(0, Math.round(l.start * 1000));
    const dur = Math.max(1, Math.round((l.end - l.start) * 1000));
    const words = l.words.length > 1 ? l.words : distributeWords(l.text, l.start, l.end);
    const inner = words
      .map((w) => {
        const ws = Math.max(0, Math.round((w.start - l.start) * 1000));
        const wd = Math.max(1, Math.round((w.end - w.start) * 1000));
        const clean = w.text.replace(/[<>]/g, '');
        return `<${ws},${wd},0>${clean}`;
      })
      .join('');
    return `[${start},${dur}]${inner}`;
  });
  return [...head, ...body].join('\n') + '\n';
}

/**
 * SRT with inline styling. SRT has no style header, but `<font color face>` and
 * `<b>` are understood by most players (VLC, PotPlayer, mpv, Premiere).
 */
export function toSRTStyled(lines: Line[], project: Project): string {
  const st = project.style;
  const face = escXml(st.fontFamily);
  return lines
    .filter((l) => l.text.trim())
    .map((l, i) => {
      const row = resolveRowStyle(st, rowOf(l));
      const text = escXml(l.text);
      const styled = `<font color="${row.baseColor}" face="${face}">${text}</font>`;
      const body = st.fontWeight >= 600 ? `<b>${styled}</b>` : styled;
      return `${i + 1}\n${formatTimecode(l.start)} --> ${formatTimecode(l.end)}\n${body}\n`;
    })
    .join('\n');
}

/* ------------------------------------------------------------- Aegisub ASS */

const ASS_ALIGN: Record<Align, number> = { left: 4, center: 5, right: 6 };

/** #rrggbb -> &HAABBGGRR (ASS stores blue, green, red with an alpha byte). */
function assColor(hex: string, alpha = 0): string {
  const clean = (hex || '#ffffff').replace('#', '');
  const full = clean.length === 3 ? clean.replace(/./g, (c) => c + c) : clean.padEnd(6, '0').slice(0, 6);
  const r = full.slice(0, 2);
  const g = full.slice(2, 4);
  const b = full.slice(4, 6);
  const a = Math.max(0, Math.min(255, Math.round(alpha)))
    .toString(16)
    .padStart(2, '0');
  return `&H${a}${b}${g}${r}`.toUpperCase();
}

/** H:MM:SS.cc, the timestamp format of an ASS event. */
function assTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor(cs / 6000) % 60;
  const s = Math.floor(cs / 100) % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
}

/** Override blocks use braces and backslashes, so the lyric text must not contain them. */
const assText = (s: string): string => s.replace(/\\/g, '').replace(/[{}]/g, '').replace(/\r?\n/g, '\\N');

/**
 * `{\k}` runs in centiseconds. Every character of the line is written back, so
 * the words stay separated the way the lyric was authored — ASS has no implied
 * spaces between karaoke runs, and joining them produced "Mỗiđêmdài…".
 */
function assKaraoke(line: Line): string {
  const words = line.words.length > 1 ? line.words : distributeWords(line.text, line.start, line.end);
  const pairs = words
    .map((word) => ({ word, label: word.text.replace(/\s+/g, ' ').trim() }))
    .filter((p) => p.label !== '');
  const parts: string[] = [];
  let clock = line.start;

  const timing = (w: Line['words'][number]) => {
    const start = Number.isFinite(w.start) ? w.start : clock;
    const end = Math.max(start + 0.01, Number.isFinite(w.end) ? w.end : start + 0.2);
    return { start, end, dur: Math.max(1, Math.round((end - start) * 100)) };
  };

  const walk = alignWords(
    line.text,
    pairs.map((p) => p.label),
  );
  if (!walk) {
    // The text no longer matches the syllables: keep a space between the runs
    // rather than fusing every syllable into one word.
    pairs.forEach(({ word, label }, i) => {
      const { dur } = timing(word);
      parts.push(`{\\k${dur}}${i === 0 ? '' : ' '}${assText(label)}`);
    });
    return parts.join('');
  }

  pairs.forEach(({ word, label }, i) => {
    const { end } = timing(word);
    const lead = walk.gaps[i];
    const dur = Math.max(0, Math.round((end - clock) * 100));
    // The gap before a word (its space) is timed with that word, so the text
    // stays exactly as authored and no `{\k0}` runs appear between syllables.
    parts.push(`{\\k${dur}}${assText(lead + label)}`);
    clock = Math.max(clock, end);
  });
  if (walk.tail) parts.push(assText(walk.tail));
  return parts.join('');
}

/**
 * Which row each line is drawn on in an exported file. When the project keeps
 * everything on one row the preview still shows two lines, so the export
 * alternates them — otherwise a two-line song collapses onto one line.
 */
function exportRows(lines: Line[]): Map<string, LyricRow> {
  if (new Set(lines.map(rowOf)).size > 1) return new Map(lines.map((l) => [l.id, rowOf(l)]));
  return new Map(arrangeRows(lines).map((l) => [l.id, rowOf(l)]));
}

/**
 * Aegisub ASS 4.0+ script. One style per lyric row (so each singer can have its
 * own font colour and karaoke colour) and a `\pos`/`\an`/`\fad` override on
 * every event, which reproduces the two-row layout and the line transition.
 */
export function toASS(lines: Line[], project: Project): string {
  const st = project.style;
  const items = [...lines].filter((l) => l.text.trim()).sort((a, b) => a.start - b.start);
  const shadow = st.shadowEnabled
    ? Math.max(1, Math.round((Math.abs(st.shadowOffsetX) + Math.abs(st.shadowOffsetY) + st.shadowBlur / 4) / 2))
    : 0;
  const rowStyle = (row: 0 | 1): string => {
    const eff = resolveRowStyle(st, row);
    const own = st.rows?.[row];
    const label = (own?.label || `Row ${row + 1}`).replace(/[,\r\n]/g, ' ').trim() || `Row ${row + 1}`;
    return [
      `Style: ${label}`,
      st.fontFamily,
      Math.round(st.fontSize),
      assColor(eff.highlightColor),
      assColor(eff.baseColor),
      assColor(st.strokeColor),
      assColor(st.shadowColor),
      st.fontWeight >= 600 ? -1 : 0,
      0,
      0,
      0,
      100,
      100,
      Math.round(st.tracking),
      0,
      1,
      st.strokeEnabled ? Math.max(0, Math.round(st.strokeWidth)) : 0,
      shadow,
      ASS_ALIGN[st.rows?.[row]?.align ?? st.align],
      10,
      10,
      10,
      1,
    ].join(',');
  };

  const rows = exportRows(items);
  const place = (line: Line) => {
    const row = rows.get(line.id) ?? 0;
    const own = st.rows?.[row];
    return {
      row,
      align: own?.align ?? st.align,
      x: Math.round(own?.x ?? st.posX),
      y: Math.round(own?.y ?? st.posY + row * st.fontSize * st.lineGap),
      styleName: (own?.label || `Row ${row + 1}`).replace(/[,\r\n]/g, ' ').trim() || `Row ${row + 1}`,
    };
  };

  const events: string[] = [];
  items.forEach((line, i) => {
    const at = place(line);
    const placement = `\\an${ASS_ALIGN[at.align]}\\pos(${at.x},${at.y})`;
    const overrides = [placement];
    if (st.transition !== 'none' && (st.fadeIn > 0 || st.fadeOut > 0)) {
      overrides.push(`\\fad(${Math.round(st.fadeIn)},${Math.round(st.fadeOut)})`);
    }

    // A two-line layout shows the upcoming line on the free row while the
    // current one is sung; without this event only one line is ever visible.
    const prev = i > 0 ? items[i - 1] : null;
    const prevRow = prev ? rows.get(prev.id) : undefined;
    if (prev && prevRow != null && prevRow !== at.row && prev.start < line.start - 0.2) {
      events.push(
        `Dialogue: 0,${assTime(prev.start)},${assTime(line.start)},${at.styleName},,0,0,0,,` +
          `{${placement}\\alpha&H80&\\fscx70\\fscy70\\fad(120,0)}${assText(line.text)}`,
      );
    }

    events.push(
      `Dialogue: 1,${assTime(line.start)},${assTime(line.end)},${at.styleName},,0,0,0,,{${overrides.join('')}}${assKaraoke(line)}`,
    );
  });

  const header = [
    '[Script Info]',
    `Title: ${(project.title || 'Karaoke').replace(/[\r\n]/g, ' ')}`,
    'ScriptType: v4.00+',
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    'PlayResX: ' + st.width,
    'PlayResY: ' + st.height,
    'YCbCr Matrix: TV.601',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    rowStyle(0),
    rowStyle(1),
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  return [...header, ...events].join('\n') + '\n';
}

export function toTTML(lines: Line[], project: Project): string {
  const st = project.style;
  const body = lines
    .filter((l) => l.text.trim())
    .map((l) => {
      const inner =
        l.words.length > 1
          ? l.words
              .map((w) => `<span begin="${formatTimecode(w.start)}" end="${formatTimecode(w.end)}">${escXml(w.text)}</span>`)
              .join(' ')
          : escXml(l.text);
      return `      <p begin="${formatTimecode(l.start)}" end="${formatTimecode(l.end)}">${inner}</p>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<tt xmlns="http://www.w3.org/ns/ttml"
    xmlns:tts="http://www.w3.org/ns/ttml#styling"
    xmlns:ttp="http://www.w3.org/ns/ttml#parameter"
    xmlns:ttm="http://www.w3.org/ns/ttml#metadata"
    ttp:timeBase="media" xml:lang="vi">
  <head>
    <metadata>
      <ttm:title>${escXml(project.title || 'Karaoke')}</ttm:title>
    </metadata>
    <styling>
      <style xml:id="karaoke"
        tts:fontFamily="${escXml(st.fontFamily)}"
        tts:fontSize="${st.fontSize}px"
        tts:fontWeight="${st.fontWeight >= 600 ? 'bold' : 'normal'}"
        tts:color="${st.baseColor}"
        tts:textAlign="${st.align}" />
      <style xml:id="active" style="karaoke" tts:color="${st.highlightColor}" />
    </styling>
    <layout>
      <region xml:id="bottom" tts:origin="${st.posX}px ${st.posY}px" tts:displayAlign="center" />
    </layout>
  </head>
  <body>
    <div>
${body}
    </div>
  </body>
</tt>
`;
}
