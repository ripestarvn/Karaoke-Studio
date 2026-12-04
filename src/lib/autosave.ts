import type { Project } from '../types';

/**
 * Crash-safe autosave. The project and its embedded media are written to
 * IndexedDB (large media would blow past localStorage's quota); a project-only
 * copy goes to localStorage as a last-resort fallback when IndexedDB is not
 * available. Only the newest draft is kept.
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
  if (await writeDb(draft)) return true;
  // Media is too large for localStorage; keep at least the lyrics and style.
  try {
    localStorage.setItem(LS_KEY, JSON.stringify({ ...draft, audio: null, background: null }));
    return true;
  } catch {
    return false;
  }
}

/** Newest draft from any storage backend, or null. */
export async function loadDraft(): Promise<AutosaveDraft | null> {
  const fromDb = await readDb();
  if (fromDb) return fromDb;
  return readFallback();
}

export async function clearDraft(): Promise<void> {
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* storage can be unavailable; nothing else to clean up */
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
