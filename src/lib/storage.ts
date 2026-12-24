// Tiny promise-based IndexedDB wrapper with graceful localStorage fallback.
// Used for offline SOS queue, cached alert snapshots, and last-known GPS fixes.

const DB_NAME = 'aapada_setu_db_v1';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            db.createObjectStore(STORE_NAME);
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

export async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb();
  if (db) {
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
        req.onerror = () => resolve(readLocalFallback<T>(key));
      } catch {
        resolve(readLocalFallback<T>(key));
      }
    });
  }
  return readLocalFallback<T>(key);
}

export async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          writeLocalFallback(key, value);
          resolve();
        };
      } catch {
        writeLocalFallback(key, value);
        resolve();
      }
    });
    return;
  }
  writeLocalFallback(key, value);
}

function readLocalFallback<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(`as_kv_${key}`);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeLocalFallback<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(`as_kv_${key}`, JSON.stringify(value));
  } catch {
    // Storage quota full or private mode
  }
}
