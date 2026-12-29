import { idbClear, idbDelete, idbDeleteExpired, idbGetAll, idbSet } from './idbCache';

interface CacheEntry<T> {
  data: T;
  timestamp: number;
  ttl?: number;
  etag?: string;
  promise: Promise<T> | null;
}

const DEFAULT_TTL = 5 * 60 * 1000;
const STORAGE_KEY = '__kmj_spa_cache_v1';
const MAX_ENTRIES = 80;
const MAX_TOTAL_JSON_SIZE = 4 * 1024 * 1024;
const BRANCH_KEY = 'currentBranchId';
const ACCESS_TOKEN_KEY = 'accessToken';

const store = new Map<string, CacheEntry<unknown>>();

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  return atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
}

// Durable (IndexedDB) entries outlive a tab, so keys must be scoped by user as
// well as branch to avoid serving one account's snapshots to another account
// that later signs in on the same browser.
function cacheOwner(): string {
  try {
    const token = localStorage.getItem(ACCESS_TOKEN_KEY);
    const part = token?.split('.')[1];
    if (!part) return 'anon';
    const payload = JSON.parse(base64UrlDecode(part)) as { sub?: string };
    return payload.sub || 'anon';
  } catch {
    return 'anon';
  }
}

// Cache entries are scoped to the active branch. Without this, a switch to
// another branch in the same browser would keep serving the previous branch's
// cached GET snapshots (dashboard, reports, lists) for up to a TTL period.
function currentBranchId(): string {
  try {
    return localStorage.getItem(BRANCH_KEY) || 'default';
  } catch {
    return 'default';
  }
}

function scopedKey(key: string, branchId = currentBranchId(), owner = cacheOwner()): string {
  return `${owner}:${branchId || 'default'}:${key}`;
}

function isExpired(entry: CacheEntry<unknown>, customTtl?: number): boolean {
  const ttl = customTtl ?? entry.ttl ?? DEFAULT_TTL;
  return Date.now() - entry.timestamp > ttl;
}

function hydrate(): void {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<
      string,
      { data: unknown; timestamp: number; ttl?: number; etag?: string }
    >;
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry && typeof entry.timestamp === 'number') {
        store.set(key, {
          data: entry.data,
          timestamp: entry.timestamp,
          ttl: entry.ttl,
          etag: entry.etag,
          promise: null,
        });
      }
    }
  } catch {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
  }
}

// Keep reads synchronous, but serialize bursts of related responses only once.
let pendingWrite: ReturnType<typeof setTimeout> | undefined;
function schedulePersist() {
  if (pendingWrite === undefined) pendingWrite = setTimeout(persist, 60);
}
if (typeof window !== 'undefined')
  window.addEventListener('pagehide', () => {
    if (pendingWrite !== undefined) persist();
  });
function persist(): void {
  clearTimeout(pendingWrite);
  pendingWrite = undefined;

  try {
    if (store.size > MAX_ENTRIES) {
      const sorted = [...store.entries()]
        .filter(([, e]) => !e.promise)
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
      while (store.size > MAX_ENTRIES && sorted.length > 0) {
        const oldest = sorted.shift();
        if (oldest) store.delete(oldest[0]);
      }
    }

    const out: Record<string, { data: unknown; timestamp: number; ttl?: number; etag?: string }> =
      {};
    store.forEach((entry, key) => {
      if (!entry.promise) {
        out[key] = {
          data: entry.data,
          timestamp: entry.timestamp,
          ttl: entry.ttl,
          etag: entry.etag,
        };
      }
    });

    const keys = Object.keys(out).sort((a, b) => out[b]!.timestamp - out[a]!.timestamp);
    const chunks: string[] = [];
    let size = 2;
    for (const key of keys) {
      const chunk = JSON.stringify(key) + ':' + JSON.stringify(out[key]);
      const nextSize = size + chunk.length + (chunks.length ? 1 : 0);
      if (nextSize > MAX_TOTAL_JSON_SIZE) {
        store.delete(key);
        continue;
      }
      size = nextSize;
      chunks.push(chunk);
    }
    const json = '{' + chunks.join(',') + '}';
    if (json.length === 2) {
      sessionStorage.removeItem(STORAGE_KEY);
      return;
    }
    sessionStorage.setItem(STORAGE_KEY, json);
  } catch {
    /* storage unavailable or quota exceeded — non-fatal */
  }
}

export function getCacheSnapshot<T>(
  key: string,
  customTtl?: number
): { data: T | null; exists: boolean; expired: boolean; etag?: string } {
  const entry = store.get(scopedKey(key)) as CacheEntry<T> | undefined;
  if (!entry) return { data: null, exists: false, expired: false };
  return {
    data: entry.data,
    exists: true,
    expired: isExpired(entry, customTtl),
    etag: entry.etag,
  };
}

export function setCache<T>(
  key: string,
  data: T,
  ttl?: number,
  branchId?: string,
  etag?: string
): void {
  const scoped = scopedKey(key, branchId);
  const timestamp = Date.now();
  store.set(scoped, { data, timestamp, ttl, etag, promise: null });
  schedulePersist();
  void idbSet({ key: scoped, data, timestamp, ttl, etag }).catch(() => {});
}

// Reads started before invalidation must not repopulate stale snapshots.
let revision = 0;
export function cacheRevision(): number {
  return revision;
}

export function invalidateCache(key: string): void {
  revision++;
  const scoped = scopedKey(key);
  store.delete(scoped);
  persist();
  void idbDelete(scoped).catch(() => {});
}

/**
 * Evicts every cached path (any query string) that starts with `prefix` for
 * the active branch. Used by the sync engine so one changed entity only drops
 * the affected route caches instead of the whole browser cache.
 */
export function invalidateCacheByPath(prefix: string): number {
  revision++;
  const owner = cacheOwner();
  const branch = currentBranchId() || 'default';
  const needle = `${owner}:${branch}:${prefix}`;
  const keys = [...store.keys()].filter((key) => key.startsWith(needle));
  for (const key of keys) {
    store.delete(key);
    void idbDelete(key).catch(() => {});
  }
  if (keys.length > 0) persist();
  return keys.length;
}

export function clearAllCache(): void {
  revision++;
  store.clear();
  persist();
  void idbClear().catch(() => {});
}

/**
 * Rehydrates the durable IndexedDB layer into the in-memory store. Called once
 * during bootstrap so the first render can serve cached snapshots before the
 * network round trip completes.
 */
export async function hydrateFromIdb(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const start = revision;
    await idbDeleteExpired();
    const records = await idbGetAll();
    if (start !== revision || records.length === 0) return;

    records.sort((a, b) => a.timestamp - b.timestamp);
    for (const record of records) {
      if (!record || typeof record.timestamp !== 'number') continue;
      const existing = store.get(record.key);
      if (existing && existing.timestamp >= record.timestamp) continue;
      store.set(record.key, {
        data: record.data,
        timestamp: record.timestamp,
        ttl: record.ttl,
        etag: record.etag,
        promise: null,
      });
    }

    if (store.size > MAX_ENTRIES) {
      const sorted = [...store.entries()]
        .filter(([, entry]) => !entry.promise)
        .sort((a, b) => a[1].timestamp - b[1].timestamp);
      while (store.size > MAX_ENTRIES && sorted.length > 0) {
        const oldest = sorted.shift();
        if (oldest) store.delete(oldest[0]);
      }
    }
  } catch {
    /* IndexedDB unavailable or blocked — memory cache still works */
  }
}

hydrate();
