import api from '../api';
import { invalidateCacheByPath } from '../hooks/cacheStore';

interface SyncChange {
  id: string;
  entity: string;
  entityId: string;
  operation: 'upsert' | 'delete';
  timestamp: string;
}

interface SyncPage {
  changes: SyncChange[];
  cursor: string;
  hasMore: boolean;
}

const BRANCH_KEY = 'currentBranchId';
const CURSOR_PREFIX = 'kmj_sync_cursor:';
const POLL_INTERVAL_MS = 30 * 1000;
const MAX_PAGES_PER_RUN = 5;

const ENTITY_PATHS: Record<string, string[]> = {
  customer: ['/api/customers'],
  order: ['/api/orders'],
  bill: ['/api/bills'],
  payment: ['/api/payments', '/api/bills'],
  delivery: ['/api/delivery'],
  inventory: ['/api/inventory', '/api/lens-stock'],
  lensStock: ['/api/lens-stock', '/api/inventory'],
  visit: ['/api/visits'],
  prescription: ['/api/prescriptions'],
  settings: ['/api/settings'],
  todo: ['/api/todos'],
  fogMark: ['/api/fog-marks'],
  withdrawal: ['/api/withdrawals', '/api/inventory'],
  warehouse: ['/api/inventory', '/api/lens-stock'],
  cart: ['/api/cart'],
  communication: ['/api/communications'],
  branch: ['/api/branches'],
  camera: ['/api/cameras'],
};

let started = false;
let syncing = false;

function readLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable */
  }
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  return atob(padded.padEnd(Math.ceil(padded.length / 4) * 4, '='));
}

function currentUserId(): string {
  const token = readLocal('accessToken');
  if (!token) return 'anon';
  const part = token.split('.')[1];
  if (!part) return 'anon';
  try {
    const payload = JSON.parse(base64UrlDecode(part)) as { sub?: string };
    return payload.sub || 'anon';
  } catch {
    return 'anon';
  }
}

function cursorKey(): string {
  const branch = readLocal(BRANCH_KEY) || 'default';
  return `${CURSOR_PREFIX}${branch}:${currentUserId()}`;
}

function applyChanges(changes: SyncChange[]): void {
  const paths = new Set<string>();
  for (const change of changes) {
    const targets = ENTITY_PATHS[change.entity];
    if (targets) targets.forEach((path) => paths.add(path));
  }
  if (paths.size === 0) return;
  paths.add('/api/dashboard');

  let evicted = 0;
  for (const path of paths) evicted += invalidateCacheByPath(path);

  if (evicted > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('kmj:sync', { detail: { paths: [...paths] } }));
  }
}

async function fetchPage(since: string | null): Promise<SyncPage | null> {
  const query = since ? `?since=${encodeURIComponent(since)}` : '';
  const res = await api.get<SyncPage>(`/api/sync${query}`);
  if (!res.success || !res.data) return null;
  return res.data;
}

export async function runIncrementalSync(): Promise<void> {
  if (syncing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

  const key = cursorKey();
  const since = readLocal(key);
  if (!readLocal('accessToken')) return;

  syncing = true;
  try {
    let cursor = since;
    for (let page = 0; page < MAX_PAGES_PER_RUN; page += 1) {
      const result = await fetchPage(cursor);
      if (!result) return;

      applyChanges(result.changes);
      cursor = result.cursor;
      writeLocal(key, cursor);

      if (!result.hasMore) break;
    }
  } catch {
    /* sync failures must never break the app */
  } finally {
    syncing = false;
  }
}

export function startSyncEngine(): void {
  if (started || typeof window === 'undefined') return;
  started = true;

  void runIncrementalSync();
  window.setInterval(() => void runIncrementalSync(), POLL_INTERVAL_MS);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void runIncrementalSync();
  });
  window.addEventListener('online', () => void runIncrementalSync());
}

export function resetSyncCursor(): void {
  try {
    localStorage.removeItem(cursorKey());
  } catch {
    /* storage unavailable */
  }
}
