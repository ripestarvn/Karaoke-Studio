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

const STYLE_WORDS = [
  'regular', 'bold', 'italic', 'oblique', 'light', 'medium', 'black', 'thin',
  'semibold', 'condensed', 'narrow', 'book', 'roman',
];

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length);
  const read = fs.readSync(fd, buffer, 0, length, position);
  return read === length ? buffer : buffer.subarray(0, read);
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
      if (family) names.push(family);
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
          if (clean) found.add(clean);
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
