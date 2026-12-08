export interface IdbCacheRecord<T> {
  key: string;
  data: T;
  timestamp: number;
  ttl?: number;
  etag?: string;
}

const DB_NAME = 'kmj_spa_cache';
const DB_VERSION = 1;
const STORE = 'entries';
const MAX_RECORDS = 200;
const MAX_TOTAL_JSON_SIZE = 8 * 1024 * 1024;
const PRUNE_EVERY = 20;

let dbPromise: Promise<IDBDatabase> | null = null;
let writesSincePrune = 0;

export function isIdbAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openDb(): Promise<IDBDatabase> {
  if (!isIdbAvailable()) return Promise.reject(new Error('IndexedDB unavailable'));
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: 'key' });
        store.createIndex('timestamp', 'timestamp', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openDb();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    requestToPromise(request).then(resolve, reject);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function idbGet<T>(key: string): Promise<IdbCacheRecord<T> | null> {
  if (!isIdbAvailable()) return null;
  try {
    const record = await withStore<IdbCacheRecord<T> | undefined>(
      'readonly',
      (store) => store.get(key) as IDBRequest<IdbCacheRecord<T> | undefined>
    );
    return record ?? null;
  } catch {
    return null;
  }
}

export async function idbSet<T>(record: IdbCacheRecord<T>): Promise<void> {
  if (!isIdbAvailable()) return;
  try {
    await withStore<IDBValidKey>('readwrite', (store) => store.put(record));
    writesSincePrune += 1;
    if (writesSincePrune >= PRUNE_EVERY) {
      writesSincePrune = 0;
      await idbPrune();
    }
  } catch {
    /* quota or storage failure is non-fatal */
  }
}

export async function idbDelete(key: string): Promise<void> {
  if (!isIdbAvailable()) return;
  try {
    await withStore<undefined>('readwrite', (store) => store.delete(key));
  } catch {
    /* ignore */
  }
}

export async function idbClear(): Promise<void> {
  if (!isIdbAvailable()) return;
  try {
    await withStore<undefined>('readwrite', (store) => store.clear());
  } catch {
    /* ignore */
  }
}

export async function idbGetAll(): Promise<IdbCacheRecord<unknown>[]> {
  if (!isIdbAvailable()) return [];
  try {
    return await withStore<IdbCacheRecord<unknown>[]>('readonly', (store) => store.getAll());
  } catch {
    return [];
  }
}

export async function idbDeleteExpired(now = Date.now()): Promise<void> {
  if (!isIdbAvailable()) return;
  try {
    const records = await idbGetAll();
    const expired = records.filter((record) => {
      const ttl = record.ttl;
      return ttl !== undefined && now - record.timestamp > ttl;
    });
    if (expired.length === 0) return;
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const record of expired) store.delete(record.key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}

export async function idbPrune(maxRecords = MAX_RECORDS): Promise<void> {
  if (!isIdbAvailable()) return;
  try {
    const records = await idbGetAll();
    const sorted = [...records].sort((a, b) => a.timestamp - b.timestamp);

    let totalSize = 0;
    const keep = new Set<string>();
    const survivors: IdbCacheRecord<unknown>[] = [];
    for (let i = sorted.length - 1; i >= 0; i -= 1) {
      const record = sorted[i]!;
      const size = JSON.stringify(record.data).length;
      if (survivors.length >= maxRecords) break;
      if (totalSize + size > MAX_TOTAL_JSON_SIZE && survivors.length > 0) break;
      totalSize += size;
      keep.add(record.key);
      survivors.push(record);
    }

    const drop = records.filter((record) => !keep.has(record.key));
    if (drop.length === 0) return;

    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      for (const record of drop) store.delete(record.key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  } catch {
    /* ignore */
  }
}
