import type { ApiResponse } from './types';
import { cacheRevision, getCacheSnapshot, setCache, clearAllCache } from './hooks/cacheStore';

const API_URL = import.meta.env.VITE_API_URL || '';

const GET_CACHE_TTL = 60 * 1000;
const NON_CACHE_PATHS = [
  '/api/workspace/todos',
  '/api/workspace/catalog',
  '/api/workspace/options',
  '/api/portal/',
  '/api/reports/',
  '/api/dashboard/stats',
  '/api/sync',
  '/api/orders',
  '/api/bills',
  '/api/payments',
  '/api/communications/',
  '/api/auth/me',
];
const AUTH_PATHS = [
  '/auth/login',
  '/auth/register',
  '/auth/register-owner',
  '/auth/staff-login',
  '/auth/refresh',
];

const TOKEN_KEYS = {
  ACCESS: 'accessToken',
  REFRESH: 'refreshToken',
} as const;

const BRANCH_KEY = 'currentBranchId';

const inflightGetRequests = new Map<string, Promise<ApiResponse<unknown>>>();

interface RequestOptions extends RequestInit {
  signal?: AbortSignal;
}

let refreshPromise: Promise<boolean> | null = null;

function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEYS.ACCESS);
  } catch {
    return null;
  }
}

function getBranchId(): string | null {
  try {
    return localStorage.getItem(BRANCH_KEY);
  } catch {
    return null;
  }
}

function getInflightKey(path: string): string | null {
  if (AUTH_PATHS.some((p) => path.includes(p))) return null;
  return `${cacheRevision()}:${getBranchId() || 'default'}:${getToken() || ''}:${path}`;
}

function buildHeaders(isJson = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (isJson) headers['Content-Type'] = 'application/json';
  headers['Accept'] = 'application/json';
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const branchId = getBranchId();
  if (branchId) headers['x-branch-id'] = branchId;
  return headers;
}

async function tryRefresh(): Promise<boolean> {
  const refresh = (() => {
    try {
      return localStorage.getItem(TOKEN_KEYS.REFRESH);
    } catch {
      return null;
    }
  })();
  if (!refresh) return false;

  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(`${API_URL}/api/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh }),
        });
        if (res.status === 429) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 1500));
            continue;
          }
          return false;
        }
        const data = await res.json();
        if (data.success && data.data?.access) {
          try {
            localStorage.setItem(TOKEN_KEYS.ACCESS, data.data.access);
          } catch {
            /* storage full or unavailable */
          }
          return true;
        }
        return false;
      } catch {
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 1500));
          continue;
        }
        return false;
      }
    }
    return false;
  })();

  refreshPromise.finally(() => {
    refreshPromise = null;
  });

  return refreshPromise;
}

function clearTokens(): void {
  try {
    localStorage.removeItem(TOKEN_KEYS.ACCESS);
    localStorage.removeItem(TOKEN_KEYS.REFRESH);
  } catch {
    /* storage unavailable */
  }
}

const refreshing = new Set<string>();

function refreshInBackground(
  path: string,
  init: RequestInit,
  cacheBranchId: string,
  etag?: string
): void {
  const key = getInflightKey(path);
  if (!key || refreshing.has(key)) return;
  refreshing.add(key);
  void (async () => {
    try {
      const headers: Record<string, string> = {
        ...((init.headers as Record<string, string>) || {}),
      };
      if (etag) headers['If-None-Match'] = etag;

      const clean: RequestInit = { ...init, headers, signal: undefined };
      const res = await fetch(`${API_URL}${path}`, clean);

      if (getInflightKey(path) !== key) return;
      if (res.status === 304) {
        const snap = getCacheSnapshot(path);
        if (snap.exists) {
          setCache(path, snap.data, GET_CACHE_TTL, cacheBranchId, etag);
        }
        return;
      }

      if (!res.ok) return;
      if (!(res.headers.get('content-type') || '').includes('application/json')) return;
      const text = await res.text();
      const payload = text ? JSON.parse(text) : {};
      if (getInflightKey(path) === key && payload?.success && payload.data !== undefined) {
        const nextEtag = res.headers.get('etag') || undefined;
        setCache(path, payload.data, GET_CACHE_TTL, cacheBranchId, nextEtag);
      }
    } catch {
      /* background refresh failure is non-fatal */
    } finally {
      refreshing.delete(key);
    }
  })();
}

async function request<T = unknown>(
  path: string,
  init: RequestOptions = {},
  retries = 2,
  cacheBranchId = getBranchId() || 'default',
  revision = cacheRevision()
): Promise<ApiResponse<T>> {
  const isLoginPath = AUTH_PATHS.some((p) => path.includes(p));
  const isGet = !init.method || init.method.toUpperCase() === 'GET';
  const canCache =
    isGet &&
    !isLoginPath &&
    !NON_CACHE_PATHS.some((p) => path.includes(p)) &&
    !init.signal?.aborted;

  if (canCache) {
    const snap = getCacheSnapshot<T>(path);
    if (snap.exists) {
      if (!snap.expired) {
        return { success: true, data: snap.data as T };
      }
      void refreshInBackground(path, init, cacheBranchId, snap.etag);
      return { success: true, data: snap.data as T };
    }
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, init);
  } catch {
    if (isGet && retries > 0 && !init.signal?.aborted) {
      await new Promise((r) => setTimeout(r, 1000));
      return request<T>(path, init, retries - 1, cacheBranchId, revision);
    }
    if (!isGet)
      return {
        success: false,
        message: 'Could not confirm the change. Check the record before trying again.',
      };
    return { success: false, message: 'Network error. Please check your connection.' };
  }

  if (res.status === 401 && !isLoginPath) {
    const refreshed = await tryRefresh();
    if (refreshed) {
      const newToken = getToken();
      const newHeaders: Record<string, string> = {
        ...((init.headers as Record<string, string>) || {}),
        Authorization: `Bearer ${newToken}`,
      };
      res = await fetch(`${API_URL}${path}`, { ...init, headers: newHeaders });
    } else {
      clearTokens();
      window.location.hash = '#/login';
      return { success: false, message: 'Session expired. Please login again.' };
    }
  }

  if (res.status === 304) {
    const snap = getCacheSnapshot<T>(path);
    return snap.exists ? { success: true, data: snap.data as T } : { success: true };
  }

  const text = await res.text();
  let payload: ApiResponse<T>;
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { success: false, message: text || res.statusText };
  }

  if (!res.ok) {
    return {
      success: false,
      message: payload.message || res.statusText,
      data: payload.data,
    };
  }

  // Any successful write (POST/PUT/PATCH/DELETE) changes the underlying data,
  // so all cached GET snapshots are now stale and must be dropped. Otherwise
  // pages like the customer profile or dashboard keep serving the pre-write
  // snapshot from the stale-while-revalidate cache.
  // Catalog additions affect only the uncached suggestion lists.
  if (!isGet && !(path === '/api/workspace/options' && init.method === 'POST')) {
    clearAllCache();
  }

  if (
    canCache &&
    revision === cacheRevision() &&
    new Headers(init.headers).get('Authorization') ===
      (getToken() ? `Bearer ${getToken()}` : null) &&
    (res.headers.get('content-type') || '').includes('application/json') &&
    payload.success &&
    payload.data !== undefined
  ) {
    const etag = res.headers.get('etag') || undefined;
    setCache(path, payload.data, GET_CACHE_TTL, cacheBranchId, etag);
  }
  return payload;
}

// ─── Public API ──────────────────────────────────────────────────────────────

export function createCancelableGet<T = unknown>(
  path: string
): { promise: Promise<ApiResponse<T>>; abort: () => void } {
  const controller = new AbortController();
  const promise = request<T>(path, {
    headers: buildHeaders(false),
    signal: controller.signal,
  });
  return { promise, abort: () => controller.abort() };
}

export function get<T = unknown>(path: string): Promise<ApiResponse<T>> {
  const key = getInflightKey(path);
  if (!key) return request<T>(path, { headers: buildHeaders(false) });

  const existing = inflightGetRequests.get(key);
  if (existing) return existing as Promise<ApiResponse<T>>;

  const cacheBranchId = getBranchId() || 'default';
  const promise = request<T>(path, { headers: buildHeaders(false) }, 2, cacheBranchId);
  inflightGetRequests.set(key, promise);
  const cleanup = () => {
    if (inflightGetRequests.get(key) === promise) inflightGetRequests.delete(key);
  };
  void promise.then(cleanup, cleanup);
  return promise;
}

export async function post<T = unknown>(path: string, body: unknown): Promise<ApiResponse<T>> {
  return request<T>(path, {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify(body),
  });
}

export async function put<T = unknown>(path: string, body: unknown): Promise<ApiResponse<T>> {
  return request<T>(path, {
    method: 'PUT',
    headers: buildHeaders(true),
    body: JSON.stringify(body),
  });
}

export async function del<T = unknown>(path: string): Promise<ApiResponse<T>> {
  return request<T>(path, {
    method: 'DELETE',
    headers: buildHeaders(false),
  });
}

export async function patch<T = unknown>(path: string, body: unknown): Promise<ApiResponse<T>> {
  return request<T>(path, {
    method: 'PATCH',
    headers: buildHeaders(true),
    body: JSON.stringify(body),
  });
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEYS.ACCESS, token);
  } catch {
    /* storage unavailable */
  }
}

export function setRefreshToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEYS.REFRESH, token);
  } catch {
    /* storage unavailable */
  }
}

export function clearToken(): void {
  clearTokens();
}

export type { ApiResponse };
export default { get, post, put, patch, del, setToken, setRefreshToken, clearToken };
