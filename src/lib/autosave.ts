import type { Project } from '../types';

/**
 * Crash-safe autosave. The project and its embedded media are written to
 * IndexedDB (large media would blow past localStorage's quota); a project-only
 * copy goes to localStorage as a last-resort fallback when IndexedDB is not
 * available. Only the newest draft is kept.
 *
 * The desktop app also keeps the draft as a real file on disk, and writes one
 * save file per project, so work survives a restart even if browser storage is
 * cleared. The newest copy wins when the app starts.
 */

const DB_NAME = 'karaoke-studio-autosave';
const STORE = 'drafts';
const DRAFT_KEY = 'latest';
const LS_KEY = 'karaoke-studio.autosave.v1';

export interface AutosaveMedia {
  /** data: URL so the draft survives an app restart. */
  data: string;
  name: string;
}

export interface AutosaveDraft {
  /** Epoch milliseconds of the last write. */
  savedAt: number;
  project: Project;
  audio: AutosaveMedia | null;
  background: (AutosaveMedia & { kind: 'image' | 'video' }) | null;
}

/** Electron bridge for save files; absent in the browser build. */
export interface DraftSaveBridge {
  writeDraft: (text: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  readDraft: () => Promise<{ ok: boolean; path?: string; text?: string }>;
  clearDraft: () => Promise<{ ok: boolean }>;
  writeProject: (title: string, text: string) => Promise<{ ok: boolean; path?: string; error?: string }>;
  reveal: () => Promise<{ ok: boolean; path?: string; error?: string }>;
}

declare global {
  interface Window {
    karaokeDraft?: DraftSaveBridge;
  }
}

function saveBridge(): DraftSaveBridge | undefined {
  return typeof window !== 'undefined' ? window.karaokeDraft : undefined;
}

/** True when the app can keep save files on disk (desktop build). */
export function saveFilesAvailable(): boolean {
  return !!saveBridge();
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
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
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

function writeDb(draft: AutosaveDraft): Promise<boolean> {
  return openDb().then(
    (db) =>
      new Promise<boolean>((resolve) => {
        if (!db) {
          resolve(false);
          return;
        }
        try {
          const tx = db.transaction(STORE, 'readwrite');
          tx.objectStore(STORE).put(draft, DRAFT_KEY);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
          tx.onabort = () => resolve(false);
        } catch {
          resolve(false);
        }
      }),
  );
}

function readDb(): Promise<AutosaveDraft | null> {
  return openDb().then(
    (db) =>
      new Promise<AutosaveDraft | null>((resolve) => {
        if (!db) {
          resolve(null);
          return;
        }
        try {
          const tx = db.transaction(STORE, 'readonly');
          const request = tx.objectStore(STORE).get(DRAFT_KEY);
          request.onsuccess = () => resolve(valid(request.result) ? (request.result as AutosaveDraft) : null);
          request.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        } catch {
          resolve(null);
        }
      }),
  );
}

function valid(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const draft = value as AutosaveDraft;
  return (
    typeof draft.savedAt === 'number' &&
    !!draft.project &&
    typeof draft.project === 'object' &&
    Array.isArray(draft.project.lines) &&
    !!draft.project.style
  );
}

function readFallback(): AutosaveDraft | null {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AutosaveDraft;
    return valid(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Persist the current draft. Returns false when nothing could be written. */
export async function saveDraft(draft: AutosaveDraft): Promise<boolean> {
  const bridge = saveBridge();
  let diskOk = false;
  if (bridge) {
    try {
      diskOk = (await bridge.writeDraft(JSON.stringify(draft))).ok;
    } catch {
      diskOk = false;
    }
  }
  if (await writeDb(draft)) return true;
  // Media is too large for localStorage; keep at least the lyrics and style.
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ ...draft, audio: null, background: null }));
    return true;
  } catch {
    return diskOk;
  }
}

/** Newest draft from any storage backend, or null. */
export async function loadDraft(): Promise<AutosaveDraft | null> {
  const found: AutosaveDraft[] = [];
  const fromDb = await readDb();
  if (fromDb) found.push(fromDb);

  const bridge = saveBridge();
  if (bridge) {
    try {
      const result = await bridge.readDraft();
      if (result.ok && result.text) {
        const parsed: unknown = JSON.parse(result.text);
        if (valid(parsed)) found.push(parsed as AutosaveDraft);
      }
    } catch {
      /* a broken save file must not stop the app from starting */
    }
  }

  const fallback = readFallback();
  if (fallback) found.push(fallback);
  if (!found.length) return null;
  return found.sort((a, b) => b.savedAt - a.savedAt)[0];
}

/** Write one permanent save file for a saved project (desktop build). */
export async function saveProjectCopy(title: string, text: string): Promise<string | null> {
  const bridge = saveBridge();
  if (!bridge) return null;
  try {
    const result = await bridge.writeProject(title, text);
    return result.ok ? result.path ?? '' : null;
  } catch {
    return null;
  }
}

/** Open the folder that holds the save files. */
export async function revealSaveFolder(): Promise<boolean> {
  const bridge = saveBridge();
  if (!bridge) return false;
  try {
    return (await bridge.reveal()).ok;
  } catch {
    return false;
  }
}

export async function clearDraft(): Promise<void> {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* storage can be unavailable; nothing else to clean up */
  }
  const bridge = saveBridge();
  if (bridge) {
    try {
      await bridge.clearDraft();
    } catch {
      /* the next autosave overwrites it anyway */
    }
  }
  const db = await openDb();
  if (!db) return;
  try {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(DRAFT_KEY);
  } catch {
    /* best effort */
  }
}
