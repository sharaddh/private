import { describe, it, expect, vi, beforeEach } from "vitest";

const { findFirst, findMany, create, deleteMany } = vi.hoisted(() => ({
  findFirst: vi.fn(),
  findMany: vi.fn(),
  create: vi.fn(),
  deleteMany: vi.fn(),
}));

vi.mock("../db/prisma", () => ({
  prisma: { syncChange: { findFirst, findMany, create, deleteMany } },
}));

vi.mock("../utils/logger", () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

import { getChanges, pruneSyncChanges, recordChange } from "./sync.service";

describe("sync.service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findFirst.mockResolvedValue(null);
    findMany.mockResolvedValue([]);
    create.mockResolvedValue({});
    deleteMany.mockResolvedValue({ count: 0 });
  });

  it("returns a baseline cursor with no changes when since is missing", async () => {
    findFirst.mockResolvedValue({ id: 42n });
    const result = await getChanges("branch-1", undefined);
    expect(result).toEqual({ changes: [], cursor: "42", hasMore: false });
    expect(findMany).not.toHaveBeenCalled();
  });

  it("treats an invalid cursor as a baseline handshake", async () => {
    findFirst.mockResolvedValue({ id: 7n });
    const result = await getChanges("branch-1", "abc");
    expect(result.cursor).toBe("7");
    expect(findMany).not.toHaveBeenCalled();
  });

  it("returns changes after the cursor with stringified ids", async () => {
    findMany.mockResolvedValue([
      {
        id: 11n,
        entity: "order",
        entityId: "order-1",
        operation: "delete",
        createdAt: new Date("2026-01-02T03:04:05.000Z"),
      },
    ]);
    const result = await getChanges("branch-1", "10", 500);
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { branchId: "branch-1", id: { gt: 10n } }, take: 500 })
    );
    expect(result).toEqual({
      changes: [
        {
          id: "11",
          entity: "order",
          entityId: "order-1",
          operation: "delete",
          timestamp: "2026-01-02T03:04:05.000Z",
        },
      ],
      cursor: "11",
      hasMore: false,
    });
  });

  it("records mutations without throwing on failure", async () => {
    create.mockRejectedValue(new Error("db down"));
    await expect(recordChange("branch-1", "customer", "c-1", "upsert")).resolves.toBeUndefined();
    expect(create).toHaveBeenCalledWith({
      data: { branchId: "branch-1", entity: "customer", entityId: "c-1", operation: "upsert" },
    });
  });

  it("prunes changes older than the retention window", async () => {
    deleteMany.mockResolvedValue({ count: 3 });
    await expect(pruneSyncChanges(30)).resolves.toBe(3);
    expect(deleteMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: expect.any(Date) } },
    });
  });
});
