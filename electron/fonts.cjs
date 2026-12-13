// List the font families installed on this computer, for the font picker.
// Reads only the `name` table of each TTF / OTF / TTC file in the Windows font
// folders, so the editor offers the same fonts as the rest of the system.
const fs = require('fs');
const os = require('os');
const path = require('path');

const FONT_DIRS = () => {
  const windir = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  return [path.join(windir, 'Fonts'), path.join(local, 'Microsoft', 'Windows', 'Fonts')];
};

// Families that cannot set Vietnamese lyric text: emoji, symbol and icon faces,
// plus the Segoe UI sub-families that carry one alphabet or one weight only.
const HIDDEN = [
  'emoji', 'symbol', 'icon', 'mdl2', 'webdings', 'wingdings', 'marlett',
  'dingbat', 'awesome', 'hololens', 'fluent', 'historic', 'variable',
  'semilight', 'material', 'print', 'script',
];

function isHidden(name) {
  const lower = name.toLowerCase();
  return HIDDEN.some((word) => lower.includes(word));
}

const STYLE_WORDS = [
  'regular', 'bold', 'italic', 'oblique', 'light', 'medium', 'black', 'thin',
  'semibold', 'condensed', 'narrow',
];

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length);
  const read = fs.readSync(fd, buffer, 0, length, position);
  return read === length ? buffer : buffer.subarray(0, read);
}

// Letters that a Vietnamese lyric needs: đ, ế, ộ and ắ.
const VIETNAMESE = [0x0111, 0x1ebf, 0x1ed9, 0x1eaf];

/** Offset and length of one table in a font face, or null when it is absent. */
function tableRange(fd, base, tag) {
  const header = readAt(fd, base, 12);
  if (header.length < 12) return null;
  const version = header.readUInt32BE(0);
  if (![0x00010000, 0x4f54544f, 0x74727565, 0x74797031].includes(version)) return null;
  const tableCount = header.readUInt16BE(4);
  if (tableCount > 512) return null;
  const tableDir = readAt(fd, base + 12, tableCount * 16);
  for (let i = 0; i + 16 <= tableDir.length; i += 16) {
    if (tableDir.toString('latin1', i, i + 4) === tag) {
      return { offset: tableDir.readUInt32BE(i + 8), length: tableDir.readUInt32BE(i + 12) };
    }
  }
  return null;
}

/** True when the character map of this face has a glyph for a code point. */
function cmapHas(sub, format, cp) {
  if (format === 4) {
    if (sub.length < 14) return false;
    const segCount = sub.readUInt16BE(6) / 2;
    const endAt = 14;
    const startAt = endAt + segCount * 2 + 2;
    for (let i = 0; i < segCount; i++) {
      const end = sub.readUInt16BE(endAt + i * 2);
      const start = sub.readUInt16BE(startAt + i * 2);
      if (cp >= start && cp <= end) return true;
    }
    return false;
  }
  if (format === 12) {
    if (sub.length < 16) return false;
    const groups = sub.readUInt32BE(12);
    for (let i = 0; i < Math.min(groups, 20000); i++) {
      const at = 16 + i * 12;
      if (at + 12 > sub.length) break;
      const start = sub.readUInt32BE(at);
      const end = sub.readUInt32BE(at + 4);
      if (cp >= start && cp <= end) return true;
    }
  }
  return false;
}

/**
 * True when the face can set Vietnamese text. The picker only offers these
 * fonts, because a font without the glyphs breaks the lyric line.
 */
function setsVietnamese(fd, base) {
  const cmap = tableRange(fd, base, 'cmap');
  if (!cmap || cmap.length < 4) return false;
  const head = readAt(fd, cmap.offset, 4);
  if (head.length < 4) return false;
  const count = Math.min(head.readUInt16BE(2), 64);
  const recs = readAt(fd, cmap.offset + 4, count * 8);
  let best = -1;
  for (let i = 0; i + 8 <= recs.length; i += 8) {
    const platform = recs.readUInt16BE(i);
    const encoding = recs.readUInt16BE(i + 2);
    const offset = recs.readUInt32BE(i + 4);
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) {
      if (platform === 3 && encoding === 10) {
        best = offset;
        break;
      }
      if (best < 0) best = offset;
    }
  }
  if (best < 0 || best + 4 > cmap.length) return false;
  const header = readAt(fd, cmap.offset + best, 4);
  if (header.length < 4) return false;
  const format = header.readUInt16BE(0);
  const size = format === 12 ? Math.min(cmap.length - best, 65536) : Math.min(header.readUInt16BE(2), 65536);
  if (size < 4) return false;
  const sub = readAt(fd, cmap.offset + best, size);
  return VIETNAMESE.every((cp) => cmapHas(sub, format, cp));
}

/** Read the family (nameID 1) or full name (nameID 4) from one font face. */
function faceFamily(fd, base) {
  const header = readAt(fd, base, 12);
  if (header.length < 12) return '';
  const version = header.readUInt32BE(0);
  // 0x00010000 is TrueType, 0x4F54544F is CFF/OpenType.
  if (![0x00010000, 0x4f54544f, 0x74727565, 0x74797031].includes(version)) return '';
  const tableCount = header.readUInt16BE(4);
  if (tableCount > 512) return '';
  const tableDir = readAt(fd, base + 12, tableCount * 16);
  let offset = -1;
  let length = 0;
  for (let i = 0; i + 16 <= tableDir.length; i += 16) {
    if (tableDir.toString('latin1', i, i + 4) === 'name') {
      offset = tableDir.readUInt32BE(i + 8);
      length = tableDir.readUInt32BE(i + 12);
      break;
    }
  }
  if (offset < 0 || length < 6 || length > 4 * 1024 * 1024) return '';
  const name = readAt(fd, offset, length);
  if (name.length < 6) return '';
  const count = name.readUInt16BE(2);
  const stringOffset = name.readUInt16BE(4);
  let family = '';
  let full = '';
  for (let i = 0; i < count; i++) {
    const rec = 6 + i * 12;
    if (rec + 12 > name.length) break;
    const platform = name.readUInt16BE(rec);
    const nameId = name.readUInt16BE(rec + 6);
    const size = name.readUInt16BE(rec + 8);
    const start = stringOffset + name.readUInt16BE(rec + 10);
    if (start + size > name.length) continue;
    if (nameId !== 1 && nameId !== 4) continue;
    const raw = name.subarray(start, start + size);
    let text = '';
    if (platform === 0 || platform === 3) {
      for (let p = 0; p + 1 < raw.length; p += 2) text += String.fromCharCode(raw.readUInt16BE(p));
    } else if (platform === 1) {
      text = raw.toString('latin1');
    } else {
      continue;
    }
    text = text.split(String.fromCharCode(0)).join('').trim();
    if (!text) continue;
    if (nameId === 1 && !family) family = text;
    if (nameId === 4 && !full) full = text;
  }
  return family || full;
}

function familiesOfFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = readAt(fd, 0, 12);
    if (head.length < 12) return [];
    const bases = [];
    if (head.toString('latin1', 0, 4) === 'ttcf') {
      const count = Math.min(head.readUInt32BE(8), 64);
      const offsets = readAt(fd, 12, count * 4);
      for (let i = 0; i + 4 <= offsets.length; i += 4) bases.push(offsets.readUInt32BE(i));
    } else {
      bases.push(0);
    }
    const names = [];
    for (const base of bases) {
      const family = faceFamily(fd, base);
      if (!family) continue;
      if (!setsVietnamese(fd, base)) continue;
      names.push(family);
    }
    return names;
  } finally {
    fs.closeSync(fd);
  }
}

let cached = null;

/** Installed font family names, sorted. Cached for the session. */
function listInstalledFonts() {
  if (cached) return cached;
  const found = new Set();
  for (const dir of FONT_DIRS()) {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (!lower.endsWith('.ttf') && !lower.endsWith('.otf') && !lower.endsWith('.ttc')) continue;
      try {
        for (const name of familiesOfFile(path.join(dir, entry.name))) {
          let clean = name.replace(/^@/, '').trim();
          if (!clean) continue;
          // Drop a trailing style word so a family appears once.
          const cut = clean.lastIndexOf(' ');
          if (cut > 0 && STYLE_WORDS.includes(clean.slice(cut + 1).toLowerCase())) {
            clean = clean.slice(0, cut).trim();
          }
          if (clean && !isHidden(clean)) found.add(clean);
        }
      } catch {
        /* one unreadable font should not stop the list */
      }
    }
  }
  cached = [...found].sort((a, b) => a.localeCompare(b));
  return cached;
}

module.exports = { listInstalledFonts };
