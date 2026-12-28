/**
 * Transaction-integrity / concurrency tests.
 *
 * These tests exercise the real Prisma + PostgreSQL code paths (not mocks), so
 * they require a DISPOSABLE database. They only run under
 * `vitest.integration.config.ts`, and hard-refuse to run unless the target
 * database name is `kmj_tx_test` (see the guard below). The default `npm test`
 * suite never includes this file.
 *
 * Run:
 *   $env:DATABASE_URL="postgresql://test:test@localhost:55432/kmj_tx_test?schema=public"
 *   $env:PRISMA_CONNECTION_LIMIT="20"
 *   npx vitest run --config vitest.integration.config.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../src/db/prisma";
import { ctx } from "../src/utils/requestContext";
import { istDateKey } from "../src/utils/date";
import * as inventoryService from "../src/services/inventory.service";
import * as orderService from "../src/services/order.service";
import * as billService from "../src/services/bill.service";
import * as warehouseInventoryService from "../src/services/warehouseInventory.service";
import { decrementStockForOrder, restoreStockForOrder } from "../src/services/inventory.service";

const DB_URL = process.env.DATABASE_URL ?? "";
const target = new URL(DB_URL);
if (
  target.pathname !== "/kmj_tx_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  target.searchParams.getAll("host").some((host) => !host.startsWith("/"))
) {
  throw new Error(
    "Refusing to run transaction-integrity tests: DATABASE_URL must point at the " +
      "disposable database named 'kmj_tx_test' (got a different target)."
  );
}

type Branch = { id: string };
type Customer = { id: string };

let branchA: Branch;
let branchB: Branch;
let customerA: Customer;
let customerB: Customer;
const suffix = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

function inBranch<T>(branchId: string, fn: () => Promise<T>): Promise<T> {
  return ctx.run({ branchId, requestId: "tx-test" }, fn);
}

async function cleanTransactional() {
  // Child → parent order so FK RESTRICT constraints are respected even without
  // CASCADE. Branches/users are left in place (reused per test file).
  await prisma.whatsAppReminder.deleteMany();
  await prisma.whatsAppOutbox.deleteMany();
  await prisma.whatsAppReminderRule.deleteMany();
  await prisma.payment.deleteMany();
  await prisma.billStockItem.deleteMany();
  await prisma.billItem.deleteMany();
  await prisma.bill.deleteMany();
  await prisma.orderStockItem.deleteMany();
  await prisma.delivery.deleteMany();
  await prisma.order.deleteMany();
  await prisma.prescription.deleteMany();
  await prisma.visit.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.inventory.deleteMany();
  await prisma.billNumberCounter.deleteMany();
  await prisma.warehouseInventoryMovementHistory.deleteMany();
  await prisma.warehouseInventory.deleteMany();
}

async function seedInventory(branchId: string, sku: string, quantity: number) {
  return prisma.inventory.create({
    data: { branchId, sku, quantity, model: sku, brand: "TestBrand", category: "Specs" },
  });
}

async function qty(branchId: string, sku: string): Promise<number> {
  const row = await prisma.inventory.findFirst({ where: { branchId, sku } });
  return row?.quantity ?? 0;
}

beforeAll(async () => {
  branchA = await prisma.branch.create({
    data: { name: "TX Branch A", code: `TXTEST-A-${suffix}`, dbName: `txa_${suffix}` },
  });
  branchB = await prisma.branch.create({
    data: { name: "TX Branch B", code: `TXTEST-B-${suffix}`, dbName: `txb_${suffix}` },
  });
});

beforeEach(async () => {
  await cleanTransactional();
  customerA = await prisma.customer.create({
    data: { branchId: branchA.id, name: "Customer A", mobile: "9000000001" },
  });
  customerB = await prisma.customer.create({
    data: { branchId: branchB.id, name: "Customer B", mobile: "9000000002" },
  });
});

afterAll(async () => {
  await cleanTransactional();
  await prisma.branch.deleteMany({ where: { id: { in: [branchA.id, branchB.id] } } });
  await prisma.$disconnect();
});

describe("inventory atomicity", () => {
  it("never oversells the last unit under concurrent orders", async () => {
    await seedInventory(branchA.id, "SKU-LAST", 1);

    const attempts = Array.from({ length: 8 }, () =>
      inBranch(branchA.id, () =>
        orderService.createOrder({
          customerId: customerA.id,
          frame: "SKU-LAST",
          quantity: 1,
        })
      )
    );
    const settled = await Promise.allSettled(attempts);

    const fulfilled = settled.filter((r) => r.status === "fulfilled");
    const rejected = settled.filter((r) => r.status === "rejected");
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(7);

    expect(await qty(branchA.id, "SKU-LAST")).toBe(0);
    // Failed transactions must not leave phantom order rows behind.
    const orderCount = await prisma.order.count({ where: { branchId: branchA.id } });
    expect(orderCount).toBe(1);
  });

  it("treats duplicate lines for the same SKU as one aggregated demand", async () => {
    await seedInventory(branchA.id, "SKU-DUP", 1);

    await expect(
      prisma.$transaction((tx) =>
        decrementStockForOrder(
          {
            stockItems: [
              { sku: "SKU-DUP", quantity: 1 },
              { sku: "SKU-DUP", quantity: 1 },
            ],
          },
          tx,
          branchA.id
        )
      )
    ).rejects.toThrow(/Insufficient stock/);

    expect(await qty(branchA.id, "SKU-DUP")).toBe(1);
  });

  it("rolls back every line when one line in a multi-product order is short", async () => {
    await seedInventory(branchA.id, "SKU-MULTI-A", 5);
    await seedInventory(branchA.id, "SKU-MULTI-B", 1);

    const first = await prisma.$transaction((tx) =>
      decrementStockForOrder(
        {
          stockItems: [
            { sku: "SKU-MULTI-A", quantity: 2 },
            { sku: "SKU-MULTI-B", quantity: 1 },
          ],
        },
        tx,
        branchA.id
      )
    );
    expect(first).toEqual(
      expect.arrayContaining([
        { sku: "SKU-MULTI-A", quantity: 2 },
        { sku: "SKU-MULTI-B", quantity: 1 },
      ])
    );
    expect(await qty(branchA.id, "SKU-MULTI-A")).toBe(3);
    expect(await qty(branchA.id, "SKU-MULTI-B")).toBe(0);

    // B is now empty: the whole second order must roll back, leaving A at 3.
    await expect(
      prisma.$transaction((tx) =>
        decrementStockForOrder(
          {
            stockItems: [
              { sku: "SKU-MULTI-A", quantity: 2 },
              { sku: "SKU-MULTI-B", quantity: 1 },
            ],
          },
          tx,
          branchA.id
        )
      )
    ).rejects.toThrow(/Insufficient stock/);

    expect(await qty(branchA.id, "SKU-MULTI-A")).toBe(3);
    expect(await qty(branchA.id, "SKU-MULTI-B")).toBe(0);
  });

  it("keeps branch inventory isolated", async () => {
    await seedInventory(branchA.id, "SKU-ISO", 1);
    await seedInventory(branchB.id, "SKU-ISO", 5);

    await inBranch(branchB.id, () =>
      orderService.createOrder({
        customerId: customerB.id,
        frame: "SKU-ISO",
        quantity: 1,
      })
    );
    expect(await qty(branchB.id, "SKU-ISO")).toBe(4);
    expect(await qty(branchA.id, "SKU-ISO")).toBe(1);

    await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-ISO",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-ISO")).toBe(0);

    await expect(
      inBranch(branchA.id, () =>
        orderService.createOrder({
          customerId: customerA.id,
          frame: "SKU-ISO",
          quantity: 1,
        })
      )
    ).rejects.toThrow(/Insufficient stock/);
    expect(await qty(branchA.id, "SKU-ISO")).toBe(0);
    expect(await qty(branchB.id, "SKU-ISO")).toBe(4);
  });

  it("restores stock exactly once under a concurrent cancel (double-tap)", async () => {
    await seedInventory(branchA.id, "SKU-CANCEL", 2);
    const order = await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-CANCEL",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-CANCEL")).toBe(1);

    const settled = await Promise.allSettled([
      inBranch(branchA.id, () => orderService.updateOrderStatus(order.id, { status: "Cancelled" })),
      inBranch(branchA.id, () => orderService.updateOrderStatus(order.id, { status: "Cancelled" })),
    ]);

    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    // Restored once, back to the original 2 — never 3.
    expect(await qty(branchA.id, "SKU-CANCEL")).toBe(2);
  });

  it("restores stock exactly once under a concurrent double-delete", async () => {
    await seedInventory(branchA.id, "SKU-DEL", 2);
    const order = await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-DEL",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-DEL")).toBe(1);

    const settled = await Promise.allSettled([
      inBranch(branchA.id, () => orderService.deleteOrder(order.id)),
      inBranch(branchA.id, () => orderService.deleteOrder(order.id)),
    ]);

    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await qty(branchA.id, "SKU-DEL")).toBe(2);
  });

  it("restores exactly once across sequential restore calls only when invoked", async () => {
    await seedInventory(branchA.id, "SKU-RESTORE", 0);
    await prisma.$transaction((tx) =>
      restoreStockForOrder({ stockItems: [{ sku: "SKU-RESTORE", quantity: 2 }] }, tx, branchA.id)
    );
    expect(await qty(branchA.id, "SKU-RESTORE")).toBe(2);
  });
});

describe("warehouse stock adjustment", () => {
  it("never drives warehouse quantity negative under concurrent decrements", async () => {
    const item = await prisma.warehouseInventory.create({
      data: { sku: `WH-${suffix}`, quantity: 1 },
    });

    const settled = await Promise.allSettled(
      Array.from({ length: 8 }, () => warehouseInventoryService.adjustStock(item.id, -1))
    );

    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const row = await prisma.warehouseInventory.findUnique({ where: { id: item.id } });
    expect(row?.quantity).toBe(0);
  });
});

describe("generic order edit (PUT /orders/:id)", () => {
  it("restores stock when status is cancelled through the edit path, exactly once", async () => {
    await seedInventory(branchA.id, "SKU-EDIT", 2);
    const order = await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-EDIT",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-EDIT")).toBe(1);

    await inBranch(branchA.id, () => orderService.updateOrder(order.id, { status: "Cancelled" }));
    expect(await qty(branchA.id, "SKU-EDIT")).toBe(2);

    // Repeated edit to the same status is a stock no-op.
    await inBranch(branchA.id, () => orderService.updateOrder(order.id, { status: "Cancelled" }));
    expect(await qty(branchA.id, "SKU-EDIT")).toBe(2);
  });

  it("restores exactly once under a concurrent double cancel through the edit path", async () => {
    await seedInventory(branchA.id, "SKU-EDIT-RACE", 2);
    const order = await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-EDIT-RACE",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-EDIT-RACE")).toBe(1);

    const settled = await Promise.allSettled([
      inBranch(branchA.id, () => orderService.updateOrder(order.id, { status: "Cancelled" })),
      inBranch(branchA.id, () => orderService.updateOrder(order.id, { status: "Cancelled" })),
    ]);
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await qty(branchA.id, "SKU-EDIT-RACE")).toBe(2);
  });

  it("does not touch stock when editing non-status fields", async () => {
    await seedInventory(branchA.id, "SKU-EDIT-FIELDS", 2);
    const order = await inBranch(branchA.id, () =>
      orderService.createOrder({
        customerId: customerA.id,
        frame: "SKU-EDIT-FIELDS",
        quantity: 1,
      })
    );
    expect(await qty(branchA.id, "SKU-EDIT-FIELDS")).toBe(1);

    await inBranch(branchA.id, () =>
      orderService.updateOrder(order.id, { frameBrand: "Edited", framePrice: 250 })
    );
    expect(await qty(branchA.id, "SKU-EDIT-FIELDS")).toBe(1);
  });
});

describe("bill numbering", () => {
  it("issues unique, gap-free numbers under concurrent checkouts", async () => {
    const N = 12;
    const attempts = Array.from({ length: N }, (_, i) =>
      inBranch(branchA.id, () =>
        billService.createBill(
          { items: [{ description: `frame ${i}`, quantity: 1, unitPrice: 100 }] },
          customerA.id
        )
      )
    );
    const settled = await Promise.allSettled(attempts);
    const rejected = settled.filter((r) => r.status === "rejected");
    if (rejected.length > 0) {
      throw (rejected[0] as PromiseRejectedResult).reason;
    }

    const numbers = settled.map(
      (r) => (r as PromiseFulfilledResult<{ billNumber: string }>).value.billNumber
    );
    expect(new Set(numbers).size).toBe(N);

    const dateKey = istDateKey(new Date()).replace(/-/g, "");
    const prefix = `BILL-${dateKey}-`;
    for (const n of numbers) expect(n).toMatch(/^BILL-\d{8}-\d{4}$/);

    const sequences = numbers.map((n) => Number(n.slice(prefix.length))).sort((a, b) => a - b);
    expect(sequences).toEqual(Array.from({ length: N }, (_, i) => i + 1));

    // Every bill was persisted with its unique number.
    const persisted = await prisma.bill.count({ where: { branchId: branchA.id } });
    expect(persisted).toBe(N);
  });

  it("continues from the highest pre-existing canonical bill instead of colliding", async () => {
    const dateKey = istDateKey(new Date()).replace(/-/g, "");
    const prefix = `BILL-${dateKey}-`;

    // Simulate bills created before the counter table existed.
    await prisma.bill.create({
      data: {
        billNumber: `${prefix}0007`,
        customerId: customerA.id,
        branchId: branchA.id,
      },
    });
    // Non-canonical legacy number must be ignored when seeding.
    await prisma.bill.create({
      data: {
        billNumber: `BILL-${Date.now()}-legacy`,
        customerId: customerA.id,
        branchId: branchA.id,
      },
    });

    const next = await inBranch(branchA.id, () => billService.generateBillNumber());
    expect(next).toBe(`${prefix}0008`);

    const after = await inBranch(branchA.id, () => billService.generateBillNumber());
    expect(after).toBe(`${prefix}0009`);

    // Existing bill numbers are never rewritten.
    const legacy = await prisma.bill.findFirst({ where: { billNumber: `${prefix}0007` } });
    expect(legacy).not.toBeNull();
  });

  it("restores bill stock exactly once under concurrent cancels", async () => {
    await seedInventory(branchA.id, "SKU-BILL", 4);
    const bill = await inBranch(branchA.id, () =>
      billService.createBill(
        { items: [{ description: "frame", quantity: 1, unitPrice: 100 }] },
        customerA.id
      )
    );
    await prisma.billStockItem.create({
      data: { billId: bill.id, sku: "SKU-BILL", quantity: 1 },
    });

    const settled = await Promise.allSettled([
      inBranch(branchA.id, () => billService.updateBill(bill.id, { status: "Cancelled" })),
      inBranch(branchA.id, () => billService.updateBill(bill.id, { status: "Cancelled" })),
    ]);
    expect(settled.some((r) => r.status === "fulfilled")).toBe(true);
    // One restore (4 → 5), never two (would be 6).
    expect(await qty(branchA.id, "SKU-BILL")).toBe(5);

    // A later repeat cancel is a no-op for stock.
    await inBranch(branchA.id, () => billService.updateBill(bill.id, { status: "Cancelled" }));
    expect(await qty(branchA.id, "SKU-BILL")).toBe(5);
  });

  it("restores bill stock exactly once under concurrent double-delete", async () => {
    await seedInventory(branchA.id, "SKU-BILL-DEL", 4);
    const bill = await inBranch(branchA.id, () =>
      billService.createBill(
        { items: [{ description: "frame", quantity: 1, unitPrice: 100 }] },
        customerA.id
      )
    );
    await prisma.billStockItem.create({
      data: { billId: bill.id, sku: "SKU-BILL-DEL", quantity: 1 },
    });

    const settled = await Promise.allSettled([
      inBranch(branchA.id, () => billService.deleteBill(bill.id)),
      inBranch(branchA.id, () => billService.deleteBill(bill.id)),
    ]);
    expect(settled.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await qty(branchA.id, "SKU-BILL-DEL")).toBe(5);
  });
});

it("allows just one concurrent first-owner registration on a fresh database", async () => {
  if (await prisma.user.count({ where: { role: "owner" } })) return;
  const { registerOwner } = await import("../src/services/auth.service");
  const usernames = [`first-a-${suffix}`, `first-b-${suffix}`];
  try {
    const results = await Promise.allSettled(
      usernames.map((username) => registerOwner({ username, password: suffix }, ""))
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({
      reason: { statusCode: 403 },
    });
  } finally {
    await prisma.user.deleteMany({ where: { username: { in: usernames } } });
  }
});

it("omits legacy camera passwords and ignores password edits", async () => {
  const cameras = await import("../src/services/camera.service");
  const row = await prisma.camera.create({
    data: { serialNumber: suffix, name: "Test", password: "fixture" },
  });
  try {
    const edit = { name: "Changed", password: "ignored" };
    expect(await cameras.updateCamera(row.id, edit)).not.toHaveProperty("password");
    expect(await cameras.getCamera(row.id)).not.toHaveProperty("password");
    expect(await cameras.getCameraStatus(row.id)).not.toHaveProperty("password");
    expect((await cameras.listCameras())[0]).not.toHaveProperty("password");
    expect((await prisma.camera.findUniqueOrThrow({ where: { id: row.id } })).password).toBe(
      "fixture"
    );
  } finally {
    await prisma.camera.delete({ where: { id: row.id } });
  }
});

it("limits inventory reads, stock changes and imports to the current branch", async () => {
  const other = await seedInventory(branchB.id, "SHARED", 8);
  await inBranch(branchA.id, async () => {
    expect(await inventoryService.listInventory()).toEqual([]);
    expect((await inventoryService.skuExists("SHARED")).exists).toBe(false);
    await expect(inventoryService.getInventoryById(other.id)).rejects.toThrow("not found");
    await expect(inventoryService.adjustStock(other.id, -1)).rejects.toThrow("not found");
    await expect(inventoryService.deleteInventory(other.id)).rejects.toThrow("not found");
    await inventoryService.importInventory([{ sku: "SHARED", quantity: 3 }]);
    expect((await inventoryService.getInventoryBySku("SHARED")).quantity).toBe(3);
  });
  expect(await qty(branchB.id, "SHARED")).toBe(8);
});

it("advances each order stage once and rejects a stale In Lab action after Ready", async () => {
  await inBranch(branchA.id, async () => {
    const order = await orderService.createOrder({ customerId: customerA.id, quantity: 2 });
    const advance = (
      expectedStatus: string,
      status: string,
      expectedForwardedCount = 0,
      advanceQuantity = 2
    ) =>
      orderService.updateOrderStatus(order.id, {
        status,
        expectedStatus,
        expectedForwardedCount,
        advanceQuantity,
      });
    expect((await advance("Draft", "Ordered")).order.status).toBe("Ordered");
    const partial = await advance("Ordered", "In Lab", 0, 1);
    expect(partial.forwardedCount).toBe(1);
    expect(partial.order.status).toBe("Ordered");
    await expect(advance("Ordered", "In Lab", 0, 1)).rejects.toThrow("already updated");
    await expect(advance("Ordered", "In Lab", 1, 2)).rejects.toThrow("quantity changed");
    expect((await advance("Ordered", "In Lab", 1, 1)).order.status).toBe("In Lab");
    expect((await advance("In Lab", "Ready")).order.status).toBe("Ready");
    await expect(advance("Ordered", "In Lab")).rejects.toThrow('Current stage is "Ready"');
    expect((await orderService.listOrders({})).data[0]?.status).toBe("Ready");
    expect(await orderService.getOrderStatusCounts({})).toEqual({ Ready: 1 });
    expect((await advance("Ready", "Delivered")).order.status).toBe("Delivered");
    await expect(advance("In Lab", "Ready")).rejects.toThrow('Current stage is "Delivered"');
  });
});
