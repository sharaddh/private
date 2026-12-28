import { expect, it, vi } from "vitest";
import { claimOutboxBatch } from "./outbox";

const db = vi.hoisted(() => ({
  updateMany: vi.fn(),
  findMany: vi.fn(),
  updateManyAndReturn: vi.fn(),
}));
vi.mock("../db/prisma", () => ({ prisma: { whatsAppOutbox: db } }));

it("claims ten candidates in one update and skips rows claimed elsewhere", async () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({ id: String(i) }));
  db.findMany.mockResolvedValue(rows);
  db.updateManyAndReturn.mockResolvedValue([rows[8], rows[2]]);
  expect(await claimOutboxBatch("worker")).toEqual([rows[2], rows[8]]);
  expect(db.updateManyAndReturn).toHaveBeenCalledTimes(1);
  expect(db.updateManyAndReturn).toHaveBeenCalledWith({
    where: { ...db.findMany.mock.calls[0][0].where, id: { in: rows.map((r) => r.id) } },
    data: expect.objectContaining({ lockedBy: "worker", attempts: { increment: 1 } }),
  });
});

it("restricts overnight recovery, selection and claiming to order confirmations", async () => {
  db.findMany.mockResolvedValue([{ id: "one" }]);
  db.updateManyAndReturn.mockResolvedValue([]);
  await claimOutboxBatch("overnight", 5, true);
  for (const query of [db.updateMany, db.findMany, db.updateManyAndReturn]) {
    expect(query.mock.lastCall?.[0].where.eventType).toBe("ORDER_CONFIRMED");
  }
});
