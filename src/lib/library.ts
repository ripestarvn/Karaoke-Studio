import type { Project } from '../types';

/**
 * Saved-project library. Unlike the single autosaved draft, this keeps every
 * project the user saved from the File menu, with its audio and background
 * embedded, so the welcome screen can reopen any of them after a restart.
 */

const DB_NAME = 'karaoke-studio-library';
const DB_VERSION = 1;
const INDEX = 'index';
const DATA = 'data';

export interface LibraryMedia {
  /** data: URL of the embedded file. */
  data: string;
  name: string;
}

/** Lightweight row shown on the welcome screen; no media, no lyrics. */
export interface LibraryMeta {
  id: string;
  title: string;
  savedAt: number;
  lines: number;
  audioName: string;
  backgroundName: string;
  duration: number;
}

export interface LibraryEntry extends LibraryMeta {
  project: Project;
  audio: LibraryMedia | null;
  background: (LibraryMedia & { kind: 'image' | 'video' }) | null;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(INDEX)) db.createObjectStore(INDEX, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(DATA)) db.createObjectStore(DATA, { keyPath: 'id' });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

function write(entry: LibraryEntry): Promise<boolean> {
  return openDb().then(
    (db) =>
      new Promise<boolean>((resolve) => {
        if (!db) {
          resolve(false);
          return;
        }
        try {
          const tx = db.transaction([INDEX, DATA], 'readwrite');
          const { project: _project, audio: _audio, background: _background, ...meta } = entry;
          tx.objectStore(INDEX).put(meta);
          tx.objectStore(DATA).put(entry);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
  );
}

/** Newest first. Only the index store is read, so media is never loaded here. */
export function listProjects(): Promise<LibraryMeta[]> {
  return openDb().then(
    (db) =>
      new Promise<LibraryMeta[]>((resolve) => {
        if (!db) {
          resolve([]);
          return;
        }
        try {
          const tx = db.transaction(INDEX, 'readonly');
          const request = tx.objectStore(INDEX).getAll();
          request.onsuccess = () => {
            const rows = Array.isArray(request.result) ? (request.result as LibraryMeta[]) : [];
            resolve(rows.sort((a, b) => b.savedAt - a.savedAt));
          };
          request.onerror = () => resolve([]);
          tx.onabort = () => resolve([]);
        } catch {
          resolve([]);
        }
      }),
  );
}

export function loadProject(id: string): Promise<LibraryEntry | null> {
  return openDb().then(
    (db) =>
      new Promise<LibraryEntry | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const tx = db.transaction(DATA, 'readonly');
          const request = tx.objectStore(DATA).get(id);
          request.onsuccess = () => resolve((request.result as LibraryEntry) || null);
          request.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

export function saveProjectToLibrary(entry: LibraryEntry): Promise<boolean> {
  return write(entry);
}

export function deleteProject(id: string): Promise<boolean> {
  return openDb().then(
    (db) =>
      new Promise<boolean>((resolve) => {
        if (!db) {
          resolve(false);
          return;
        }
        try {
          const tx = db.transaction([INDEX, DATA], 'readwrite');
          tx.objectStore(INDEX).delete(id);
          tx.objectStore(DATA).delete(id);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
  );
}
