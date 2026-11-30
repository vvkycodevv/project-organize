/**
 * Local file storage in IndexedDB. Nothing leaves the computer:
 * - "files": the original bytes of every dropped document (keyed by doc id)
 * - "texts": extracted text per page, used by search and Sort Review
 * - "meta": small values such as the library folder handle
 */
const DB_NAME = 'nameless-library';
const DB_VERSION = 1;

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of ['files', 'texts', 'meta']) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

/**
 * Runs one request and settles when the transaction commits. A request can succeed and its
 * transaction still abort (a full disk raises QuotaExceededError at commit), so success is
 * only reported once the data is really stored.
 */
async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onabort = () => reject(t.error ?? req.error ?? new DOMException('Storage transaction aborted', 'AbortError'));
    t.onerror = () => reject(t.error ?? req.error);
  });
}

/** Ask the browser not to evict stored files under storage pressure (granted silently in most browsers). */
export function requestPersistentStorage() {
  void navigator.storage?.persist?.().catch(() => undefined);
}

export async function putFile(id: string, file: Blob): Promise<void> {
  await tx('files', 'readwrite', (s) => s.put(file, id));
}

export async function getFile(id: string): Promise<Blob | undefined> {
  return tx<Blob | undefined>('files', 'readonly', (s) => s.get(id));
}

export async function putTexts(id: string, pages: string[]): Promise<void> {
  await tx('texts', 'readwrite', (s) => s.put(pages, id));
}

export async function getTexts(id: string): Promise<string[] | undefined> {
  return tx<string[] | undefined>('texts', 'readonly', (s) => s.get(id));
}

export async function deleteDocData(id: string): Promise<void> {
  await tx('files', 'readwrite', (s) => s.delete(id));
  await tx('texts', 'readwrite', (s) => s.delete(id));
}

/** Every id with a stored file or page texts. */
export async function storedIds(): Promise<string[]> {
  const files = await tx<IDBValidKey[]>('files', 'readonly', (s) => s.getAllKeys());
  const texts = await tx<IDBValidKey[]>('texts', 'readonly', (s) => s.getAllKeys());
  return [...new Set([...files, ...texts].map(String))];
}

export async function putMeta(key: string, value: unknown): Promise<void> {
  await tx('meta', 'readwrite', (s) => s.put(value, key));
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return tx<T | undefined>('meta', 'readonly', (s) => s.get(key));
}

export async function clearAll(): Promise<void> {
  // 'meta' holds the connected library folder: a new library must not write into the previous one.
  for (const store of ['files', 'texts', 'meta']) await tx(store, 'readwrite', (s) => s.clear());
}

/** Every stored page text, for full-text search. */
export async function allTexts(): Promise<Map<string, string[]>> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const out = new Map<string, string[]>();
    const t = db.transaction('texts', 'readonly');
    const req = t.objectStore('texts').openCursor();
    req.onsuccess = () => {
      const cur = req.result;
      if (cur) {
        out.set(String(cur.key), cur.value as string[]);
        cur.continue();
      } else resolve(out);
    };
    req.onerror = () => reject(req.error);
  });
}
