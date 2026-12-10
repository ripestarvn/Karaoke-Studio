import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { Line, LyricRow } from '../types';

export const uid = (): string =>
  Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

/** 83.456 -> "01:23.456" */
export function formatTime(t: number, ms = true): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const milli = Math.round((t - Math.floor(t)) * 1000);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return ms ? `${p2(m)}:${p2(s)}.${String(milli).padStart(3, '0')}` : `${p2(m)}:${p2(s)}`;
}

/** 83.456 -> "00:01:23.456" (SRT / TTML style) */
export function formatTimecode(t: number): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const p2 = (n: number) => String(n).padStart(2, '0');
  return `${p2(h)}:${p2(m)}:${p2(s)}.${String(Math.round((t - Math.floor(t)) * 1000)).padStart(3, '0')}`;
}

/** LRC timestamp mm:ss.xx */
export function formatLrcTime(t: number): string {
  if (!Number.isFinite(t) || t < 0) t = 0;
  const m = Math.floor(t / 60);
  const s = t % 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(2).padStart(5, '0')}`;
}

/** Accepts "1:23.45", "00:01:23,456", "83.5", "1:23" */
export function parseTime(input: string): number | null {
  const s = input.trim().replace(',', '.');
  if (!s) return null;
  if (/^\d+(\.\d+)?$/.test(s)) {
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  const parts = s.split(':').map((p) => p.trim());
  if (parts.length > 3 || parts.some((p) => p === '' || !/^\d+(\.\d+)?$/.test(p))) return null;
  let total = 0;
  for (const p of parts) total = total * 60 + Number(p);
  return Number.isFinite(total) ? total : null;
}

/** Tell the page about something the user should see (the phone build has no toast of its own). */
function notice(message: string): void {
  window.dispatchEvent(new CustomEvent('karaoke-notice', { detail: message }));
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(blob);
  });
}

/**
 * A phone WebView cannot download a blob, so the file is written to the app
 * cache and handed to the Android share sheet, where it can be saved anywhere.
 */
async function shareOnPhone(blob: Blob, filename: string): Promise<void> {
  try {
    const file = await Filesystem.writeFile({
      path: filename,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    });
    await Share.share({ title: filename, url: file.uri, dialogTitle: filename });
  } catch (error) {
    // A cancelled share sheet is not an error worth a message.
    const message = error instanceof Error ? error.message : String(error);
    if (!/cancel/i.test(message)) notice('Could not save the file on this phone.');
  }
}

export function downloadBlob(blob: Blob, filename: string): void {
  if (Capacitor.isNativePlatform()) {
    void shareOnPhone(blob, filename);
    return;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function downloadText(text: string, filename: string, mime = 'text/plain'): void {
  downloadBlob(new Blob([text], { type: `${mime};charset=utf-8` }), filename);
}

export function safeName(name: string): string {
  return (name || 'karaoke').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
}

export function baseName(name: string): string {
  return name.replace(/\.[^./\\]+$/, '');
}

/**
 * Alternate consecutive lines between the two rows (line 1 → row 1, line 2 →
 * row 2, …) so an imported song uses both rows without any manual clicking.
 * A line that would collide with the previous one on its row takes the other
 * free row instead.
 */
export function arrangeRows(lines: Line[], rowCount = 2): Line[] {
  const rows = Math.max(1, Math.min(2, Math.floor(rowCount) || 2));
  const rowEnd = [0, 0].map(() => -1);
  const assigned = new Map<string, LyricRow>();
  let last = -1;
  for (const line of [...lines].sort((a, b) => a.start - b.start)) {
    const free: number[] = [];
    for (let r = 0; r < rows; r++) if (line.start >= rowEnd[r] - 0.001) free.push(r);
    const row = free.length === 0 ? 0 : (free.find((r) => r !== last) ?? free[0]);
    assigned.set(line.id, row as LyricRow);
    rowEnd[row] = Math.max(rowEnd[row], line.end);
    last = row;
  }
  return lines.map((line) => ({ ...line, row: assigned.get(line.id) ?? 0 }));
}

/**
 * Put lyric lines that overlap in time on different rows. Two vocals can sing
 * over each other, so a line that starts before the previous one ends goes to
 * the second row instead of covering it.
 */
export function assignLyricRows(lines: Line[]): Line[] {
  const sorted = [...lines].sort((a, b) => a.start - b.start);
  const rowEnd: [number, number] = [-1, -1];
  const rows = new Map<string, LyricRow>();
  for (const line of sorted) {
    let row: LyricRow = 0;
    if (line.start < rowEnd[0] - 0.001) {
      row = line.start < rowEnd[1] - 0.001 ? 0 : 1;
    }
    rows.set(line.id, row);
    rowEnd[row] = Math.max(rowEnd[row], line.end);
  }
  return lines.map((line) => ({ ...line, row: rows.get(line.id) ?? 0 }));
}
