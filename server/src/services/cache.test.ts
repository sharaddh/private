import { describe, it, expect, vi, beforeEach } from "vitest";

const { info, warn } = vi.hoisted(() => ({ info: vi.fn(), warn: vi.fn() }));

vi.mock("../utils/logger", () => ({
  logger: {
    debug: vi.fn(),
    info,
    warn,
    error: vi.fn(),
    audit: vi.fn(),
    child: vi.fn(),
  },
}));

vi.mock("ioredis", () => {
  class FakeRedis {
    status = "ready";
    handlers: Record<string, (() => void)[]> = {};

    on(event: string, cb: () => void) {
      (this.handlers[event] ||= []).push(cb);
      return this;
    }

    emit(event: string) {
      (this.handlers[event] || []).forEach((cb) => cb());
    }

    async get() {
      throw new Error("get failed");
    }

    async setex() {
      throw new Error("set failed");
    }

    async scan() {
      throw new Error("scan failed");
    }

    pipeline() {
      return { del: () => undefined, exec: async () => [] };
    }

    async quit() {
      this.status = "end";
    }
  }

  return { default: FakeRedis };
});

import {
  initCache,
  destroyCache,
  isConnected,
  cacheGet,
  cacheSet,
  cacheDel,
  evictBranchResponses,
  recordCacheMetric,
  getCacheMetrics,
} from "./cache";

interface FakeRedisLike {
  emit(event: string): void;
}

describe("cache metrics", () => {
  beforeEach(() => {
    info.mockClear();
    warn.mockClear();
  });

  it("records sanitized counters and no sensitive details", () => {
    const before = getCacheMetrics();

    recordCacheMetric("HIT");
    recordCacheMetric("MISS");
    recordCacheMetric("BYPASS");
    recordCacheMetric("INVALIDATION", "explicit");
    recordCacheMetric("ERROR", "get");
    recordCacheMetric("HIT", "branch:/api/orders?phone=9999999999&token=secret" as never);

    const after = getCacheMetrics();
    expect(after.HIT - before.HIT).toBe(2);
    expect(after.MISS - before.MISS).toBe(1);
    expect(after.BYPASS - before.BYPASS).toBe(1);
    expect(after.INVALIDATION - before.INVALIDATION).toBe(1);
    expect(after.ERROR - before.ERROR).toBe(1);

    for (const call of info.mock.calls) {
      expect(call[0]).toBe("cache.metric");
      const payload = call[1] as Record<string, unknown>;
      expect(payload.event).toBe("cache.metric");
      expect(Object.keys(payload).every((key) => ["event", "kind", "detail"].includes(key))).toBe(
        true
      );
    }

    const serialized = JSON.stringify(info.mock.calls);
    for (const forbidden of ["phone", "9999999999", "token", "secret", "branch:"]) {
      expect(serialized).not.toContain(forbidden);
    }
  });

  it("records cache failures without logging keys or values", async () => {
    const client = initCache("redis://unused") as unknown as FakeRedisLike;
    client.emit("connect");
    client.emit("ready");
    expect(isConnected()).toBe(true);

    const before = getCacheMetrics();
    await cacheGet("secret-key");
    await cacheSet("secret-key", "secret-value");
    await cacheDel("secret-pattern");
    const after = getCacheMetrics();

    expect(after.ERROR - before.ERROR).toBeGreaterThanOrEqual(2);
    const serialized = JSON.stringify(info.mock.calls);
    for (const forbidden of ["secret-key", "secret-value", "secret-pattern"]) {
      expect(serialized).not.toContain(forbidden);
    }

    await destroyCache();
    expect(isConnected()).toBe(false);
  });
});

it("evicts changed route families in one scan of the selected branch", async () => {
  const redis = initCache("redis://unused");
  (redis as unknown as FakeRedisLike).emit("connect");
  const scan = vi
    .spyOn(redis, "scan")
    .mockResolvedValueOnce([
      "4",
      [
        "route:user:owner:a:/api/customers?page=1",
        "route:user:owner:b:/api/customers",
        "route:user:owner:a:/api/inventory",
      ],
    ])
    .mockResolvedValueOnce(["0", ["route:staff:staff:a:/api/dashboard/stats?view=summary"]]);
  const del = vi.fn();
  vi.spyOn(redis, "pipeline").mockReturnValue({ del, exec: async () => [] } as never);
  try {
    await evictBranchResponses("a", ["/api/customers", "/api/dashboard"]);
    expect(scan).toHaveBeenCalledTimes(2);
    expect(del.mock.calls.flat()).toEqual([
      "route:user:owner:a:/api/customers?page=1",
      "route:staff:staff:a:/api/dashboard/stats?view=summary",
    ]);
  } finally {
    await destroyCache();
  }
});
