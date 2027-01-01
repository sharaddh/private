import { describe, it, expect, vi } from "vitest";
import { ctx } from "../utils/requestContext";
import { stepBackSchema } from "../validators/order.validator";
import { stepBackOrder, buildOrderWhere } from "./order.service";

const tx = vi.hoisted(() => ({
  order: {
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    findFirstOrThrow: vi.fn().mockResolvedValue({ forwardedCount: 0 }),
  },
  delivery: { findFirst: vi.fn(), updateMany: vi.fn() },
}));
vi.mock("../db/prisma", () => ({
  prisma: {
    order: {},
    customer: {},
    bill: {},
    prescription: {},
    inventory: {},
    $transaction: (run: (db: typeof tx) => unknown) => run(tx),
  },
}));
const data = {
  expectedUpdatedAt: "2026-12-01T00:00:00.000Z",
  expectedForwardedCount: 0,
  expectedStatus: "Ready",
};
const back = (overrides: Partial<typeof data> & { undoQuantity?: number } = {}) =>
  ctx.run({ branchId: "shop" }, () => stepBackOrder("o", { ...data, ...overrides }));
describe("Order corrections", () => {
  it("requires the original stage, count and timestamp", async () => {
    await back();
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: "o",
        branchId: "shop",
        status: "Ready",
        forwardedCount: 0,
        updatedAt: new Date(data.expectedUpdatedAt),
        actualDeliveryDate: null,
      },
      data: { status: "In Lab" },
    });
    expect(tx.delivery.updateMany).toHaveBeenCalledWith({
      where: { branchId: "shop", orderId: "o", status: "Ready" },
      data: { status: "Pending" },
    });
  });
  it("keeps partial corrections in the current stage", async () => {
    await back({ expectedStatus: "Ordered", expectedForwardedCount: 2, undoQuantity: 1 });
    expect(tx.order.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ data: { forwardedCount: 1 } })
    );
  });
  it("blocks stale orders and active deliveries", async () => {
    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(back()).rejects.toThrow(/changed/);
    tx.delivery.findFirst.mockResolvedValueOnce({ status: "In Transit" });
    await expect(back()).rejects.toThrow(/Delivery/);
  });
  it("protects terminal states and pair counts", async () => {
    for (const expectedStatus of ["Delivered", "Cancelled"])
      expect(stepBackSchema.safeParse({ ...data, expectedStatus }).success).toBe(false);
    await expect(back({ expectedForwardedCount: 1, undoQuantity: 2 })).rejects.toThrow(/pairs/);
  });
  it("matches displayed references and escapes wildcard characters", () => {
    expect(buildOrderWhere({ search: "ORD-AB_1%" }).OR).toContainEqual({
      id: { contains: "AB\\_1\\%", mode: "insensitive" },
    });
  });
});

describe("Delivery directory", () => {
  it("combines open stages with the promised IST day", () => {
    const where = buildOrderWhere({
      deliveryView: true,
      status: "Ready,In Lab",
      dateField: "deliveryDate",
      startDate: "2026-12-31",
      endDate: "2026-12-31",
    });
    expect(where).toMatchObject({
      status: { in: ["Ready", "In Lab"] },
      deliveryDate: {
        gte: new Date("2026-12-30T18:30:00Z"),
        lte: new Date("2026-12-31T18:29:59.999Z"),
      },
    });
  });
  it("finds an exact order and matches fallback visit bills in delivery search", () => {
    const where = buildOrderWhere({ deliveryView: true, orderId: "order-1", search: "INV-12" });
    expect(where.id).toBe("order-1");
    expect(where.OR).toContainEqual({
      visit: {
        bills: {
          some: {
            orderId: null,
            status: "Active",
            billNumber: { contains: "INV-12", mode: "insensitive" },
          },
        },
      },
    });
  });
});
