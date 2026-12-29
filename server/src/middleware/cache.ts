import { getCtx } from "../utils/requestContext";
import { Request, Response, NextFunction } from "express";
import { createHash } from "crypto";
import {
  cacheGet,
  evictBranchResponses,
  cacheSet,
  cacheDel,
  isConnected,
  recordCacheMetric,
  acquireCacheLock,
  releaseCacheLock,
  waitForCache,
} from "../services/cache";
import type { BranchRequest } from "../types";

const VOLATILE_PARAMS = ["_t", "t", "timestamp", "nonce", "cacheBust"];

interface CachedResponse {
  body: unknown;
  status: number;
  etag?: string;
}

function computeEtag(body: unknown): string {
  const json = JSON.stringify(body);
  return `W/"${createHash("sha1").update(json).digest("base64url")}"`;
}

function isFresh(req: Request, etag: string): boolean {
  const header = req.headers["if-none-match"];
  if (!header) return false;
  if (Array.isArray(header)) return header.includes(etag) || header.includes("*");
  return header === etag || header === "*";
}

function compareParams(a: [string, string], b: [string, string]): number {
  if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
  if (a[1] !== b[1]) return a[1] < b[1] ? -1 : 1;
  return 0;
}

function canonicalizePath(path: string): string {
  const separator = path.indexOf("?");
  if (separator === -1) return path;
  const pathname = path.slice(0, separator);
  const query = path.slice(separator + 1);
  const params = Array.from(new URLSearchParams(query).entries())
    .filter(([key]) => !VOLATILE_PARAMS.includes(key))
    .sort(compareParams);
  const canonicalQuery = new URLSearchParams(params).toString();
  return canonicalQuery ? `${pathname}?${canonicalQuery}` : pathname;
}

function cacheKey(req: Request): string {
  const user = (req as BranchRequest).user;
  const branchId =
    (req as BranchRequest).branchId ||
    (req.headers["x-branch-id"] as string) ||
    (req.query._branch as string) ||
    "default";
  const path = canonicalizePath(req.originalUrl);
  return `${user?.sub || "anon"}:${user?.role || "none"}:${branchId}:${path}`;
}

export function cacheRoute(ttlSeconds = 60) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" || !isConnected()) {
      res.set("x-cache", "BYPASS");
      recordCacheMetric("BYPASS");
      return next();
    }

    const key = cacheKey(req);
    let cached: CachedResponse | null;
    try {
      cached = await cacheGet<CachedResponse>(key);
    } catch {
      res.set("x-cache", "BYPASS");
      recordCacheMetric("BYPASS");
      return next();
    }
    if (cached) {
      const etag = cached.etag ?? computeEtag(cached.body);
      res.set("ETag", etag);
      if (isFresh(req, etag)) {
        res.set("x-cache", "HIT");
        recordCacheMetric("HIT");
        res.status(304).end();
        return;
      }
      res.set("x-cache", "HIT");
      recordCacheMetric("HIT");
      res.set("Cache-Control", "private, no-cache");
      return res.status(cached.status).json(cached.body);
    }

    res.set("x-cache", "MISS");
    recordCacheMetric("MISS");

    const acquired = await acquireCacheLock(key);
    if (!acquired) {
      const ready = await waitForCache<CachedResponse>(key);
      if (ready) {
        const etag = ready.etag ?? computeEtag(ready.body);
        res.set("ETag", etag);
        if (isFresh(req, etag)) {
          res.set("x-cache", "HIT");
          recordCacheMetric("HIT");
          res.status(304).end();
          return;
        }
        res.set("x-cache", "HIT");
        recordCacheMetric("HIT");
        res.set("Cache-Control", "private, no-cache");
        return res.status(ready.status).json(ready.body);
      }
    }

    const originalJson = res.json.bind(res);
    res.json = function (body: unknown) {
      if (res.statusCode < 400) {
        const etag = computeEtag(body);
        res.set("ETag", etag);
        cacheSet(key, { body, status: res.statusCode, etag }, ttlSeconds)
          .catch(() => {})
          .finally(() => {
            if (acquired) void releaseCacheLock(key);
          });
      } else if (acquired) {
        void releaseCacheLock(key);
      }
      return originalJson(body);
    };

    next();
  };
}

export async function invalidateCache(pattern: string): Promise<void> {
  const canonical = canonicalizePath(pattern);
  await cacheDel(canonical);
  recordCacheMetric("INVALIDATION", "explicit");
  if (!canonical.includes("/dashboard")) {
    await cacheDel("*:/api/dashboard*");
    recordCacheMetric("INVALIDATION", "dashboard");
  }
}

export const ENTITY_CACHE_TARGETS = {
  customer: ["/api/customers"],
  order: ["/api/orders"],
  bill: ["/api/bills"],
  payment: ["/api/payments", "/api/bills"],
  inventory: ["/api/inventory"],
  visit: ["/api/visits"],
  prescription: ["/api/prescriptions"],
  delivery: ["/api/delivery"],
  settings: ["/api/settings"],
  todo: ["/api/todos"],
  lensStock: ["/api/lens-stock"],
} as const;

export type CacheEntity = keyof typeof ENTITY_CACHE_TARGETS;

/**
 * Entity-based invalidation. Mutations declare the entities they changed and
 * the affected route caches (plus the dashboard) are evicted together.
 */
export async function invalidateEntities(...entities: CacheEntity[]): Promise<void> {
  const targets = new Set<string>();
  for (const entity of entities) {
    for (const target of ENTITY_CACHE_TARGETS[entity]) targets.add(target);
  }
  if (!targets.size) return;
  // Each explicit invalidation also clears the dashboard. Do that once per batch.
  targets.add("/api/dashboard");
  const branchId = getCtx()?.branchId;
  if (branchId) {
    await evictBranchResponses(branchId, [...targets]);
    recordCacheMetric("INVALIDATION", "explicit");
    recordCacheMetric("INVALIDATION", "dashboard");
    return;
  }
  await Promise.all(
    [...targets].map(async (target) => {
      await cacheDel(target);
      recordCacheMetric("INVALIDATION", target === "/api/dashboard" ? "dashboard" : "explicit");
    })
  );
}
