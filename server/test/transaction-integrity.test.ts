import { getCareReminderOptions, sendCareReminder } from "../src/whatsapp/careReminders";
import hindi from "../src/whatsapp/remindersHi.json";
import { ensureWhatsAppDefaults } from "../src/whatsapp/templates";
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
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi, afterEach } from "vitest";
import { prisma } from "../src/db/prisma";
import { ctx } from "../src/utils/requestContext";
import { istDateKey, shiftDateKey, istStartOfDay } from "../src/utils/date";
import {
  createInventoryWithdrawal,
  listInventoryWithdrawals,
} from "../src/services/inventoryWithdrawal.service";
import * as stock from "../src/services/inventoryStock.service";
import { getVariantBySku } from "../src/services/inventoryProduct.service";
import * as inventoryService from "../src/services/inventory.service";
import { createVisit, deleteVisit, updateVisit } from "../src/services/visit.service";
import { createVisitSchema, updateVisitSchema } from "../src/validators/visit.validator";
import { updatePrescription } from "../src/services/prescription.service";
import { updatePrescriptionSchema } from "../src/validators/prescription.validator";
import {
  createCustomer,
  deleteCustomer,
  getCustomerSuggestions,
} from "../src/services/customer.service";
import { getStats as dashboard } from "../src/services/dashboard.service";
import { getAllBranchStats } from "../src/services/warehouseAggregate.service";
import { recalculateCustomerTotals } from "../src/services/recalculate.service";
import { executeTransaction } from "../src/services/workspace.service";
import { enqueueEventSafely } from "../src/whatsapp/events";
import { processOutboxBatch } from "../src/whatsapp/outbox";
import { getMockProviderCalls, resetMockProvider } from "../src/whatsapp/mock.provider";
import { saveReminderRule } from "../src/whatsapp/reminders";
import { recordSubscription, signupText } from "../src/whatsapp/subscriptions";
import { recordWebhookPayload, processPendingWebhookEvents } from "../src/whatsapp/webhook";
import * as campaigns from "../src/whatsapp/campaign";
import { checkEligibility, updateConsent } from "../src/whatsapp/consent";
import { logPage, unsentLogs } from "../src/whatsapp/messageLogs";
import * as orderService from "../src/services/order.service";
import * as billService from "../src/services/bill.service";
import * as cartService from "../src/services/cart.service";
import * as paymentService from "../src/services/payment.service";
import { getRevenueReport, getReportRows } from "../src/services/report.service";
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
  await prisma.whatsAppMessage.deleteMany();
  await prisma.whatsAppWebhookEvent.deleteMany();
  await prisma.whatsAppSubscription.deleteMany();
  await prisma.whatsAppCampaignRecipient.deleteMany();
  await prisma.whatsAppCampaign.deleteMany();
  await prisma.whatsAppSetting.deleteMany();
  await prisma.whatsAppConsentAudit.deleteMany();
  await prisma.whatsAppPreference.deleteMany();
  await prisma.whatsAppReminder.deleteMany();
  await prisma.whatsAppOutbox.deleteMany();
  await prisma.whatsAppReminderRule.deleteMany();
  await prisma.whatsAppTrigger.deleteMany();
  await prisma.whatsAppTemplate.deleteMany();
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
  await prisma.inventoryWithdrawalV2ItemLot.deleteMany();
  await prisma.inventoryWithdrawalV2Item.deleteMany();
  await prisma.inventoryWithdrawalV2.deleteMany();
  await prisma.inventoryMovementLot.deleteMany();
  await prisma.inventoryMovement.deleteMany();
  await prisma.inventoryLot.deleteMany();
  await prisma.inventoryVariant.deleteMany();
  await prisma.inventoryProduct.deleteMany();
  await prisma.brand.deleteMany();
  await prisma.inventoryWithdrawalItem.deleteMany();
  await prisma.inventoryWithdrawal.deleteMany();
  await prisma.inventoryMovementHistory.deleteMany();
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

describe("customer deletion", () => {
  it("removes linked WhatsApp jobs and reminders, keeps STOP and message history, and restores stock once", async () => {
    const branchId = branchA.id;
    const customerId = customerA.id;
    const where = { branchId, customerId };
    const phoneE164 = "+919000000001";
    await updateConsent(branchId, customerId, {
      consentStatus: "opted_out",
      transactionalConsent: false,
      marketingConsent: false,
    });
    expect(await prisma.whatsAppConsentAudit.count({ where })).toBeGreaterThan(0);
    await seedInventory(branchId, "DELETED-SKU", 2);
    const bill = await prisma.bill.create({
      data: {
        ...where,
        billNumber: "TEST-DELETE",
        stockItems: { create: { sku: "DELETED-SKU", quantity: 1 } },
      },
    });
    await prisma.payment.create({ data: { ...where, billId: bill.id, amount: 200 } });
    const rule = await prisma.whatsAppReminderRule.create({
      data: { branchId, name: "test rule" },
    });
    await prisma.whatsAppReminder.create({
      data: { ...where, ruleId: rule.id, billId: bill.id, dueAt: new Date() },
    });
    const template = await prisma.whatsAppTemplate.create({
      data: { branchId, eventKey: "MARKETING_CAMPAIGN", metaTemplateName: "test" },
    });
    const campaign = await prisma.whatsAppCampaign.create({
      data: { branchId, templateId: template.id, name: "test" },
    });
    await prisma.whatsAppCampaignRecipient.create({
      data: { ...where, phoneE164, campaignId: campaign.id, idempotencyKey: "test-recipient" },
    });
    const outbox = await prisma.whatsAppOutbox.create({
      data: {
        ...where,
        eventType: "ORDER_CONFIRMED",
        entityType: "order",
        entityId: "test",
        eventId: "test",
        occurredAt: new Date(),
      },
    });
    const message = await prisma.whatsAppMessage.create({
      data: { ...where, phoneE164, outboxId: outbox.id, idempotencyKey: "test-message" },
    });
    await expect(inBranch(branchB.id, () => deleteCustomer(customerId))).rejects.toMatchObject({
      statusCode: 404,
    });
    const attempts = await Promise.allSettled(
      [1, 2].map(() => inBranch(branchId, () => deleteCustomer(customerId)))
    );
    expect(attempts.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await qty(branchId, "DELETED-SKU")).toBe(3);
    expect(await prisma.customer.findUnique({ where: { id: customerId } })).toBeNull();
    expect(await prisma.customer.findUnique({ where: { id: customerB.id } })).not.toBeNull();
    expect(await prisma.whatsAppOutbox.count({ where })).toBe(0);
    expect(await prisma.whatsAppSubscription.findUnique({ where: { phoneE164 } })).toMatchObject({
      choice: "stop",
    });
    expect(await prisma.whatsAppMessage.findUnique({ where: { id: message.id } })).toMatchObject({
      customerId: null,
      outboxId: null,
    });
  });

  it("rolls back all cleanup while a worker is processing an update", async () => {
    const where = { branchId: branchA.id, customerId: customerA.id };
    const event = {
      ...where,
      eventType: "ORDER_CONFIRMED",
      entityType: "order",
      entityId: "test",
      occurredAt: new Date(),
    };
    await prisma.whatsAppOutbox.createMany({
      data: [
        { ...event, eventId: "pending" },
        { ...event, eventId: "busy", status: "processing" },
      ],
    });
    await expect(inBranch(branchA.id, () => deleteCustomer(customerA.id))).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(await prisma.whatsAppOutbox.count({ where })).toBe(2);
    expect(await prisma.customer.findUnique({ where: { id: customerA.id } })).not.toBeNull();
  });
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

describe("WhatsApp counter consent", () => {
  const actor = { sub: "staff-id", username: "Counter" };
  const mobile = "9876543210";
  it("records only explicit transaction consent, attributes it and resets on a changed number", async () => {
    const c = await inBranch(branchA.id, () =>
      createCustomer({ name: "Consent test", mobile, whatsappOptInMobile: mobile }, actor)
    );
    expect(await checkEligibility(branchA.id, c.id, "transactional")).toMatchObject({
      eligible: true,
    });
    expect(await checkEligibility(branchA.id, c.id, "marketing")).toMatchObject({
      eligible: false,
    });
    expect(
      await prisma.whatsAppConsentAudit.findMany({ where: { customerId: c.id } })
    ).toMatchObject([
      { actorId: actor.sub, source: "customer_registration", toStatus: "opted_in" },
    ]);
    await prisma.customer.update({ where: { id: c.id }, data: { mobile: "9876543211" } });
    expect(await checkEligibility(branchA.id, c.id, "transactional")).toMatchObject({
      eligible: false,
      reason: "transactional_consent_missing",
    });
  });

  it("saves the new visit's customer, waits for Ordered, and queues one confirmation", async () => {
    const result = await inBranch(branchA.id, () =>
      executeTransaction(
        {
          customer: { name: "Visit customer", mobile },
          visit: {},
          order: {},
          whatsappOptInMobile: mobile,
        },
        branchA.id,
        actor
      )
    );
    const customer = result.customer as Customer;
    const order = result.order as { id: string };
    expect(await checkEligibility(branchA.id, customer.id, "transactional")).toMatchObject({
      eligible: true,
    });
    const where = { customerId: customer.id, eventType: "ORDER_CONFIRMED" };
    expect(await prisma.whatsAppOutbox.count({ where })).toBe(0);
    await inBranch(branchA.id, () =>
      orderService.updateOrderStatus(order.id, { status: "Ordered" })
    );
    expect(await prisma.whatsAppOutbox.count({ where })).toBe(1);
  });

  it("confirms an order created directly as Ordered and preserves existing marketing permission", async () => {
    const customerId = customerA.id;
    const where = { customerId };
    await prisma.whatsAppPreference.create({
      data: {
        customerId,
        branchId: branchA.id,
        phoneE164: "+919000000001",
        phoneValidationStatus: "valid",
        consentStatus: "opted_in",
        marketingConsent: true,
      },
    });
    await inBranch(branchA.id, () =>
      orderService.createOrder(
        {
          customerId,
          status: "Ordered",
          whatsappOptInMobile: "9000000001",
        },
        actor
      )
    );
    expect(await prisma.whatsAppPreference.findUnique({ where })).toMatchObject({
      transactionalConsent: true,
      marketingConsent: true,
    });
    expect(
      await prisma.whatsAppOutbox.count({ where: { customerId, eventType: "ORDER_CONFIRMED" } })
    ).toBe(1);
  });

  it("keeps unchecked, mismatched, opted-out and other-branch recipients protected", async () => {
    const customerId = customerA.id;
    const where = { customerId };
    await inBranch(branchA.id, () => executeTransaction({ customerId, order: {} }));
    expect(await prisma.whatsAppPreference.findUnique({ where })).toBeNull();
    await expect(
      inBranch(branchA.id, () =>
        executeTransaction({ customerId, order: {}, whatsappOptInMobile: mobile })
      )
    ).rejects.toThrow(/number changed/);
    await expect(
      inBranch(branchA.id, () =>
        executeTransaction({
          customerId: customerB.id,
          order: {},
          whatsappOptInMobile: "9000000002",
        })
      )
    ).rejects.toThrow();
    await prisma.whatsAppPreference.create({
      data: {
        branchId: branchA.id,
        customerId,
        consentStatus: "opted_out",
        phoneE164: "+919000000001",
      },
    });
    await expect(
      inBranch(branchA.id, () =>
        executeTransaction({ customerId, order: {}, whatsappOptInMobile: "9000000001" })
      )
    ).rejects.toThrow(/opted out/);
    expect(await prisma.order.count({ where })).toBe(1);
    expect(await prisma.whatsAppConsentAudit.count({ where })).toBe(0);
    expect((await prisma.whatsAppPreference.findUnique({ where }))?.consentStatus).toBe(
      "opted_out"
    );
  });

  it("includes masked skips and pre-send failures once, filters them and isolates branches", async () => {
    const base = {
      branchId: branchA.id,
      customerId: customerA.id,
      entityType: "order",
      entityId: "order-id",
      eventType: "ORDER_CONFIRMED",
      occurredAt: new Date(),
    };
    const skipped = await prisma.whatsAppOutbox.create({
      data: {
        ...base,
        eventId: "skip",
        status: "completed",
        lastError: "Skipped: transactional_consent_missing",
        lastErrorClass: "recipient_ineligible",
      },
    });
    const sent = await prisma.whatsAppOutbox.create({
      data: { ...base, eventId: "sent", status: "completed" },
    });
    await prisma.whatsAppOutbox.create({
      data: { ...base, eventId: "pre-fail", status: "failed", lastError: "Template unavailable" },
    });
    await prisma.whatsAppMessage.create({
      data: {
        branchId: branchA.id,
        customerId: customerA.id,
        outboxId: sent.id,
        phoneE164: "+919000000001",
        status: "delivered",
        idempotencyKey: "sent",
      },
    });
    const first = await logPage(branchA.id, { sort: "status", order: "asc" }, 1, 2);
    expect(first).toMatchObject({
      total: 3,
      pages: 2,
      data: [{ status: "delivered" }, { status: "failed" }],
    });
    const page = await logPage(
      branchA.id,
      { status: "skipped", search: "customer a", category: "utility" },
      1,
      10
    );
    expect(page).toMatchObject({
      total: 1,
      data: [
        {
          status: "skipped",
          errorCode: "transactional_consent_missing",
          phoneMasked: "******0001",
        },
      ],
    });
    expect(JSON.stringify(page)).not.toContain("9000000001");
    expect(await unsentLogs(branchB.id, [skipped.id])).toEqual([]);
    expect((await logPage(branchB.id, {}, 1, 10)).total).toBe(0);
  });
});

describe("WhatsApp customer signup and announcements", () => {
  const phone = "+919000000001";
  afterEach(() => vi.unstubAllEnvs());
  it("applies only a verified, explicit request before the first visit, and STOP wins retries", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    vi.stubEnv("META_WABA_ID", "shop");
    vi.stubEnv("META_PHONE_NUMBER_ID", "sender");
    vi.stubEnv("META_APP_SECRET", "test-secret");
    const time = Math.floor(Date.now() / 1000) - 120;
    const inbound = (id: string, body: string, at = time, sender = "sender", shop = "shop") =>
      recordWebhookPayload({
        object: "whatsapp_business_account",
        entry: [
          {
            id: shop,
            changes: [
              {
                field: "messages",
                value: {
                  metadata: { phone_number_id: sender },
                  messages: [
                    {
                      id,
                      from: phone.slice(1),
                      type: "text",
                      text: { body },
                      timestamp: String(at),
                    },
                  ],
                },
              },
            ],
          },
        ],
      });
    expect(await inbound("1", signupText, time, "wrong")).toMatchObject({ received: 0 });
    expect(await inbound("2", signupText, time, "sender", "wrong")).toMatchObject({ received: 0 });
    await inbound("3", "Hi");
    await processPendingWebhookEvents();
    expect(await prisma.whatsAppSubscription.count()).toBe(0);
    await inbound("4", signupText);
    expect(await inbound("4", signupText)).toMatchObject({ duplicates: 1 });
    await processPendingWebhookEvents();
    expect(await prisma.whatsAppPreference.count()).toBe(0);
    expect(
      (
        await prisma.whatsAppSubscription.findUniqueOrThrow({ where: { phoneE164: phone } })
      ).decidedAt.getTime()
    ).toBe(time * 1000);
    const eligible = (category: "transactional" | "marketing") =>
      checkEligibility(branchA.id, customerA.id, category);
    expect((await eligible("transactional")).eligible).toBe(true);
    expect((await eligible("marketing")).eligible).toBe(false);
    expect(await prisma.whatsAppConsentAudit.count()).toBe(1);
    await inbound("5", "STOP");
    await inbound("6", signupText, time - 1);
    await inbound("7", signupText, time);
    await processPendingWebhookEvents();
    expect(await eligible("transactional")).toMatchObject({ eligible: false, reason: "opted_out" });
    await inbound("8", signupText, time + 1);
    await processPendingWebhookEvents();
    expect((await eligible("transactional")).eligible).toBe(true);
    expect((await eligible("marketing")).eligible).toBe(false);
  });
  it("sends one confirmation for an Ordered purchase without any counter fields", async () => {
    const branchId = branchA.id,
      customerId = customerA.id;
    vi.stubEnv("WHATSAPP_PROVIDER", "mock");
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchId);
    vi.stubEnv("WHATSAPP_SEND_ENABLED", "true");
    resetMockProvider();
    await prisma.whatsAppSetting.create({ data: { branchId, sendEnabled: true } });
    const template = await prisma.whatsAppTemplate.create({
      data: {
        branchId,
        category: "utility",
        eventKey: "ORDER_CONFIRMED",
        metaTemplateName: "confirmed",
        languageCode: "en",
        localStatus: "approved_confirmed",
        headerType: "none",
        bodyParamCount: 1,
        parameterMap: [{ key: "customer_name", source: "customer_name" }],
      },
    });
    await prisma.whatsAppTrigger.create({
      data: { branchId, eventKey: "ORDER_CONFIRMED", enabled: true, templateId: template.id },
    });
    const order = await inBranch(branchId, () =>
      orderService.createOrder({ customerId, status: "Ordered" })
    );
    expect(await prisma.whatsAppPreference.findUnique({ where: { customerId } })).toMatchObject({
      phoneE164: phone,
      consentSource: "order_checkout",
      transactionalConsent: true,
      marketingConsent: false,
    });
    expect(await prisma.whatsAppConsentAudit.findFirst({ where: { customerId } })).toMatchObject({
      source: "order_checkout",
      evidence: expect.stringContaining(order.id),
    });
    await enqueueEventSafely({
      eventType: "ORDER_CONFIRMED",
      entityType: "order",
      entityId: order.id,
      customerId,
      branchId,
    });
    expect(await prisma.whatsAppConsentAudit.count({ where: { customerId } })).toBe(1);
    await processOutboxBatch("test", 10, true);
    await processOutboxBatch("test", 10, true);
    expect(getMockProviderCalls()).toHaveLength(1);
    expect(getMockProviderCalls()[0].input).toMatchObject({ to: phone, templateName: "confirmed" });
    // Meta's STOP timestamp can predate checkout if its webhook arrives late.
    await recordSubscription(phone, "stop", new Date(Date.now() - 5000), "stop");
    await inBranch(branchId, () => orderService.createOrder({ customerId, status: "Ordered" }));
    await processOutboxBatch("test", 10, true);
    expect(getMockProviderCalls()).toHaveLength(1);
    expect(await prisma.whatsAppOutbox.count({ where: { lastError: "Skipped: opted_out" } })).toBe(
      1
    );
  });
  it("automatically applies checkout permission when a draft becomes Ordered, but never for a new number before its checkout", async () => {
    const customerId = customerA.id,
      branchId = branchA.id;
    const draft = await inBranch(branchId, () => orderService.createOrder({ customerId }));
    expect((await checkEligibility(branchId, customerId, "transactional")).eligible).toBe(false);
    await inBranch(branchId, () => orderService.updateOrderStatus(draft.id, { status: "Ordered" }));
    expect(await checkEligibility(branchId, customerId, "transactional")).toMatchObject({
      eligible: true,
      phoneE164: phone,
    });
    expect((await checkEligibility(branchId, customerId, "marketing")).eligible).toBe(false);
    await prisma.customer.update({ where: { id: customerId }, data: { mobile: "9000000004" } });
    expect((await checkEligibility(branchId, customerId, "transactional")).eligible).toBe(false);
    await inBranch(branchId, () =>
      executeTransaction({ customerId, order: { status: "Ordered" } })
    );
    expect(await checkEligibility(branchId, customerId, "transactional")).toMatchObject({
      eligible: true,
      phoneE164: "+919000000004",
    });
  });

  it("keeps STOP from before a first order and invalid phones out of automatic sending", async () => {
    const customerId = customerA.id,
      branchId = branchA.id;
    await recordSubscription(phone, "stop", new Date(Date.now() - 60000), "stop");
    await inBranch(branchId, () => orderService.createOrder({ customerId, status: "Ordered" }));
    expect(await checkEligibility(branchId, customerId, "transactional")).toMatchObject({
      eligible: false,
      reason: "opted_out",
    });
    await prisma.customer.update({ where: { id: customerB.id }, data: { mobile: "invalid" } });
    await inBranch(branchB.id, () =>
      orderService.createOrder({ customerId: customerB.id, status: "Ordered" })
    );
    expect(await checkEligibility(branchB.id, customerB.id, "transactional")).toMatchObject({
      eligible: false,
      reason: "invalid_phone",
    });
    expect(await prisma.whatsAppConsentAudit.count({ where: { source: "order_checkout" } })).toBe(
      0
    );
  });

  it("rejects reminder creation and later activation without an approved payment template", async () => {
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchA.id);
    await expect(saveReminderRule(branchA.id, { enabled: true })).rejects.toThrow(
      /approved template/
    );
    const t = await prisma.whatsAppTemplate.create({
      data: {
        branchId: branchA.id,
        eventKey: "PAYMENT_BALANCE_DUE",
        category: "utility",
        metaTemplateName: "reminder",
        localStatus: "configured",
      },
    });
    const rule = await saveReminderRule(branchA.id, { name: "Payment", templateId: t.id });
    await expect(saveReminderRule(branchA.id, { id: rule.id, enabled: true })).rejects.toThrow(
      /Verify/
    );
    await prisma.whatsAppTemplate.update({
      where: { id: t.id },
      data: { localStatus: "approved_confirmed" },
    });
    expect(await saveReminderRule(branchA.id, { id: rule.id, enabled: true })).toMatchObject({
      enabled: true,
    });
    await expect(saveReminderRule(branchA.id, { id: rule.id, templateId: null })).rejects.toThrow(
      /approved template/
    );
  });
  it("respects an opt-out recorded by the owner on the same number in another branch", async () => {
    await recordSubscription(phone, "updates", new Date(Date.now() - 5000), "signup");
    const other = await prisma.customer.create({
      data: { name: "Same customer", mobile: phone.slice(-10), branchId: branchB.id },
    });
    await updateConsent(branchA.id, customerA.id, {
      consentStatus: "opted_out",
      marketingConsent: false,
      transactionalConsent: false,
    });
    expect(await checkEligibility(branchB.id, other.id, "transactional")).toMatchObject({
      eligible: false,
      reason: "opted_out",
    });
  });
  it("schedules and resumes a draft, skips a late STOP and submits once to the mock provider", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "mock");
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchA.id);
    vi.stubEnv("WHATSAPP_SEND_ENABLED", "true");
    vi.stubEnv("WHATSAPP_CAMPAIGN_SEND_ENABLED", "true");
    const branchId = branchA.id;
    await prisma.whatsAppSetting.create({
      data: { branchId, sendEnabled: true, campaignSendEnabled: true },
    });
    const template = await prisma.whatsAppTemplate.create({
      data: {
        branchId,
        eventKey: "MARKETING_CAMPAIGN",
        metaTemplateName: "news",
        languageCode: "en",
        category: "marketing",
        localStatus: "approved_confirmed",
        headerType: "none",
        bodyParamCount: 0,
        parameterMap: [],
      },
    });
    const draft = { name: "News", templateId: template.id, purpose: "marketing" as const };
    await expect(
      campaigns.createCampaign(branchId, { ...draft, purpose: "utility" })
    ).rejects.toThrow(/marketing/);
    const { id } = await campaigns.createCampaign(branchId, draft);
    await expect(campaigns.startCampaignNow(branchId, id)).rejects.toThrow(/zero eligible/);
    const other = await prisma.customer.create({
      data: { name: "Other", mobile: "9000000003", branchId },
    });
    for (const cid of [customerA.id, other.id])
      await updateConsent(branchId, cid, {
        consentStatus: "opted_in",
        marketingConsent: true,
        transactionalConsent: true,
      });
    expect((await campaigns.previewCampaign(branchId, id)).eligible).toBe(2);
    await campaigns.scheduleCampaign(branchId, id, new Date(Date.now() + 60000).toISOString());
    await campaigns.pauseCampaign(branchId, id);
    expect(await campaigns.resumeCampaign(branchId, id)).toMatchObject({ status: "SCHEDULED" });
    await campaigns.startCampaignNow(branchId, id);
    await recordSubscription(phone, "stop", new Date(), "stop");
    await prisma.whatsAppCampaignRecipient.updateMany({
      where: { campaignId: id, customerId: other.id },
      data: { status: "queued", updatedAt: new Date(Date.now() - 600000) },
    });
    await campaigns.processCampaignRecipients(branchId);
    await campaigns.processCampaignRecipients(branchId);
    expect(
      await prisma.whatsAppCampaignRecipient.findFirst({
        where: { campaignId: id, customerId: customerA.id },
      })
    ).toMatchObject({ status: "skipped", skipReason: "consent_changed" });
    expect(
      await prisma.whatsAppMessage.findMany({
        where: { campaignId: id },
        select: { customerId: true, status: true },
      })
    ).toEqual([{ customerId: other.id, status: "submitted" }]);
    expect(await prisma.whatsAppCampaign.findUnique({ where: { id } })).toMatchObject({
      status: "COMPLETED",
    });
  });
});

it("saves date-only visit edits and commits the customer count once per visit", async () => {
  const count = async () =>
    (await prisma.customer.findUniqueOrThrow({ where: { id: customerA.id } })).totalVisits;
  await inBranch(branchA.id, async () => {
    await expect(createVisit({ customerId: customerB.id })).rejects.toThrow("Customer not found");
    expect(await prisma.visit.count({ where: { customerId: customerB.id } })).toBe(0);
    const visit = await createVisit(
      createVisitSchema.parse({ customerId: customerA.id, visitDate: "2026-12-28" })
    );
    expect(visit.visitDate.toISOString()).toBe("2026-12-28T00:00:00.000Z");
    const edited = await updateVisit(
      visit.id,
      updateVisitSchema.parse({ visitDate: "2026-12-29", remarks: "Follow-up" })
    );
    expect(edited.visitDate.toISOString()).toBe("2026-12-29T00:00:00.000Z");
    expect(await count()).toBe(1);
    const attempts = await Promise.allSettled([deleteVisit(visit.id), deleteVisit(visit.id)]);
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await count()).toBe(0);
  });
});

it("withdraws the last unit once and returns the recorded SKU in history", async () => {
  await seedInventory(branchA.id, "LAST", 1);
  await seedInventory(branchB.id, "LAST", 5);
  const withdraw = () =>
    inBranch(branchA.id, () =>
      createInventoryWithdrawal({ items: [{ sku: "LAST", qty: 1, price: 25 }] })
    );
  const attempts = await Promise.allSettled([withdraw(), withdraw()]);
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await qty(branchA.id, "LAST")).toBe(0);
  expect(await qty(branchB.id, "LAST")).toBe(5);
  const history = await inBranch(branchA.id, () => listInventoryWithdrawals());
  expect(history.data).toMatchObject([
    { totalQty: 1, totalPrice: 25, items: [{ sku: "LAST", qty: 1 }] },
  ]);
  expect(await prisma.inventoryMovementHistory.count()).toBe(1);
});

it("rolls back the full withdrawal if a later SKU is unavailable", async () => {
  await seedInventory(branchA.id, "A", 5);
  await seedInventory(branchA.id, "B", 1);
  await expect(
    inBranch(branchA.id, () =>
      createInventoryWithdrawal({
        items: [
          { sku: "A", qty: 2 },
          { sku: "B", qty: 2 },
        ],
      })
    )
  ).rejects.toThrow("Insufficient stock");
  expect(await qty(branchA.id, "A")).toBe(5);
  expect(await prisma.inventoryMovementHistory.count()).toBe(0);
  expect(await prisma.inventoryWithdrawal.count()).toBe(0);
});

it("keeps V2 lots and movements in their branch and reverses a withdrawal only once", async () => {
  const input = {
    sku: "V2-TEST",
    model: "Frame",
    brand: "Example",
    quantity: 2,
    sellingPrice: 140,
  };
  const a = await inBranch(branchA.id, () => stock.createVariantWithStock(input));
  const b = await inBranch(branchB.id, () => stock.createVariantWithStock(input));
  expect(a.variant.productId).not.toEqual(b.variant.productId);
  expect(a.variant.brandId).not.toEqual(b.variant.brandId);
  expect((await inBranch(branchA.id, () => getVariantBySku(input.sku))).id).toEqual(a.variant.id);
  const withdraw = () =>
    inBranch(branchA.id, () =>
      stock.withdrawStock({ items: [{ variantId: a.variant.id, quantity: 2 }] })
    );
  const attempts = await Promise.allSettled([withdraw(), withdraw()]);
  expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  const saved = await prisma.inventoryWithdrawalV2.findMany();
  expect(saved).toMatchObject([{ totalQty: 2, branchId: branchA.id }]);
  const undo = () => inBranch(branchA.id, () => stock.reverseWithdrawal(saved[0].id));
  const reversed = await Promise.allSettled([undo(), undo()]);
  expect(reversed.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  for (const row of [a, b]) {
    expect(
      (await prisma.inventoryVariant.findUniqueOrThrow({ where: { id: row.variant.id } }))
        .stockQuantity
    ).toBe(2);
    expect(
      (await prisma.inventoryLot.findUniqueOrThrow({ where: { id: row.lot.id } })).quantity
    ).toBe(2);
  }
  expect(await prisma.inventoryMovement.count({ where: { branchId: branchA.id } })).toBe(3);
});

it("saves and clears prescription problems separately from notes during a visit", async () => {
  await inBranch(branchA.id, async () => {
    const result = await executeTransaction({
      customerId: customerA.id,
      visit: {},
      prescription: { pd: "62", notes: "Review", problems: "Sample problem" },
    });
    const rx = await prisma.prescription.findFirstOrThrow({ where: { customerId: customerA.id } });
    expect(rx).toMatchObject({
      problems: "Sample problem",
      notes: "Review",
      visitId: (result.visit as { id: string }).id,
    });
    for (const problems of ["Edited", ""]) {
      const edited = await updatePrescription(rx.id, updatePrescriptionSchema.parse({ problems }));
      expect(edited).toMatchObject({ problems, notes: "Review", pd: "62" });
    }
  });
});

it("keeps failed lens lines in the cart and withdraws the last pair just once", async () => {
  const coating = "race-" + suffix;
  const users = await Promise.all(
    [1, 2].map((i) => prisma.user.create({ data: { username: coating + i, passwordHash: "test" } }))
  );
  const userId = { in: users.map((u) => u.id) };
  try {
    await prisma.warehouseLensStock.create({
      data: { coating, pricePos: 120, quantities: { plain: { "0": 2, "1": 2 } } },
    });
    for (const u of users) await cartService.addToCart(u.id, coating, "plain", "0", 2);
    const results = await Promise.all(users.map((u) => cartService.withdrawCart(u.id, u.username)));
    expect(results.map((r) => r.totalQuantity).sort()).toEqual([0, 2]);
    const loser = users[results.findIndex((r) => !r.withdrawn)];
    const winner = users[results.findIndex((r) => r.withdrawn)];
    expect(await cartService.getCartItems(loser.id)).toMatchObject([{ quantity: 2, available: 0 }]);
    const second = await cartService.addToCart(loser.id, coating, "plain", "1", 2);
    const part = await cartService.withdrawCart(loser.id, loser.username);
    expect(part.completed).toEqual([second.id]);
    expect(part.errors).toHaveLength(1);
    expect(await cartService.getCartItems(loser.id)).toMatchObject([{ powerKey: "0" }]);
    const history = await cartService.getWithdrawals(winner.id);
    expect(history).toMatchObject([{ totalPrice: 120, items: [{ quantity: 2 }] }]);
    const dashboard = await getAllBranchStats(true);
    expect(dashboard.recentWithdrawals).toContainEqual(
      expect.objectContaining({
        _id: history[0].id,
        itemCount: 1,
        items: [expect.objectContaining({ coating, quantity: 2 })],
      })
    );
    await cartService.deleteWithdrawal(winner.id, history[0].id);
    expect(await cartService.getCartItems(loser.id)).toMatchObject([{ available: 2 }]);
  } finally {
    await prisma.cartItem.deleteMany({ where: { userId } });
    await prisma.withdrawalItem.deleteMany({ where: { coating } });
    await prisma.withdrawal.deleteMany({ where: { userId } });
    await prisma.warehouseLensStock.deleteMany({ where: { coating } });
    await prisma.user.deleteMany({ where: { id: userId } });
  }
});

it("counts active bills across pages for only the requested branch and dates", async () => {
  await prisma.bill.createMany({
    data: Array.from({ length: 53 }, (_, i) => ({
      branchId: i === 52 ? branchB.id : branchA.id,
      customerId: i === 52 ? customerB.id : customerA.id,
      billNumber: "bill-" + i,
      status: i === 51 ? "Cancelled" : "Active",
      totalAmount: 100,
      pendingAmount: 100,
      createdAt: new Date("2026-01-31T18:30:00Z"),
    })),
  });
  await inBranch(branchA.id, async () => {
    const read = (page: number, day: string) =>
      getReportRows("pending", { page, limit: 50, startDate: day, endDate: day });
    const first = await read(1, "2026-02-01");
    const second = await read(2, "2026-02-01");
    expect(first).toMatchObject({ total: 51, amount: 5100 });
    expect(second.rows).toHaveLength(1);
    expect(new Set([...first.rows, ...second.rows].map((r) => r.id)).size).toBe(51);
    expect(await read(1, "2026-01-31")).toMatchObject({ total: 0, amount: 0 });
  });
});

it("rolls back delivery without a matching bill, then settles only its own bill once", async () => {
  await inBranch(branchA.id, async () => {
    const customerId = customerA.id;
    const order = await orderService.createOrder({ customerId, status: "Ready" });
    const delivery = await prisma.delivery.create({
      data: { branchId: branchA.id, orderId: order.id, customerId, status: "Ready" },
    });
    const items = [{ description: "Frame", quantity: 1, unitPrice: 100 }];
    const unrelated = await billService.createBill({ customerId, items }, customerId);
    const deliver = (amount: number) =>
      orderService.updateOrderStatus(order.id, {
        status: "Delivered",
        collectPayment: amount,
        paymentMode: "Cash",
      });
    await expect(deliver(100)).rejects.toThrow("matching active bill");
    const create = () =>
      billService.createBill({ customerId, items, orderId: order.id }, customerId);
    const [a, b] = await Promise.all([create(), create()]);
    expect(a.id).toBe(b.id);
    await expect(deliver(101)).rejects.toThrow("pending");
    expect((await prisma.delivery.findUniqueOrThrow({ where: { id: delivery.id } })).status).toBe(
      "Ready"
    );
    expect((await orderService.listOrders({})).data[0]).toMatchObject({
      status: "Ready",
      billInfo: { pendingAmount: 100 },
    });
    await deliver(50);
    const results = await Promise.allSettled([
      orderService.collectOrderPayment(order.id, { collectPayment: 50, paymentMode: "Cash" }),
      billService.collectBillPayment(a.id, 50, "Cash"),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await prisma.payment.count({ where: { billId: a.id } })).toBe(2);
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: a.id } })).pendingAmount).toBe(0);
    expect(
      (await prisma.bill.findUniqueOrThrow({ where: { id: unrelated.id } })).pendingAmount
    ).toBe(100);
    expect(
      (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).pendingAmount
    ).toBe(100);
  });
});

it("keeps the bill, payment and customer in sync on changes and rejects a mismatched branch", async () => {
  await inBranch(branchA.id, async () => {
    const customerId = customerA.id;
    const bill = await billService.createBill(
      { customerId, items: [{ description: "test", quantity: 1, unitPrice: 90 }] },
      customerId
    );
    const check = async (amount: number) => {
      expect((await prisma.bill.findUniqueOrThrow({ where: { id: bill.id } })).pendingAmount).toBe(
        amount
      );
      expect(
        (await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).pendingAmount
      ).toBe(amount);
    };
    await expect(
      paymentService.createPayment({ customerId: customerB.id, billId: bill.id, amount: 20 })
    ).rejects.toThrow();
    const payment = await paymentService.createPayment({ customerId, billId: bill.id, amount: 40 });
    await check(50);
    await expect(paymentService.updatePayment(payment.id, { amount: 91 })).rejects.toThrow();
    await check(50);
    expect((await paymentService.updatePayment(payment.id, { amount: 65 })).amount).toBe(65);
    await check(25);
    await inBranch(branchB.id, async () => {
      await expect(paymentService.deletePayment(payment.id)).rejects.toThrow();
    });
    await paymentService.deletePayment(payment.id);
    await check(90);
    expect(await prisma.payment.count()).toBe(0);
  });
});

it("commits one complete checkout when database round trips exceed five seconds", async () => {
  const allocate = billService.generateBillNumber;
  const slowAllocation = vi
    .spyOn(billService, "generateBillNumber")
    .mockImplementationOnce(async (db) => {
      const number = await allocate(db);
      // Simulate cumulative network latency inside the real interactive transaction.
      await new Promise((resolve) => setTimeout(resolve, 5300));
      return number;
    });
  const customerId = customerA.id;
  try {
    await inBranch(branchA.id, () =>
      executeTransaction({
        customerId,
        visit: {},
        bill: { items: [{ description: "Frame", quantity: 1, unitPrice: 100 }] },
        payment: { amount: 30, mode: "Cash" },
      })
    );
    expect(slowAllocation).toHaveBeenCalledOnce();
    expect(await prisma.bill.count({ where: { customerId } })).toBe(1);
    expect(await prisma.payment.count({ where: { customerId } })).toBe(1);
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).toMatchObject({
      totalVisits: 1,
      totalSpent: 100,
      pendingAmount: 70,
    });
  } finally {
    slowAllocation.mockRestore();
  }
});

describe("Meta customer reminders", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it("verifies marketing permission and approved language, deduplicates, and submits via the Meta worker", async () => {
    const branchId = branchA.id,
      customerId = customerA.id;
    const eventKey = "CUSTOMER_EYE_CHECKUP",
      phone = "+919000000001",
      language = "hi";
    const input = { eventKey, language, phone };
    const send = () => sendCareReminder(branchId, customerId, input);
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchId);
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    for (const key of [
      "META_WABA_ID",
      "META_PHONE_NUMBER_ID",
      "META_ACCESS_TOKEN",
      "META_APP_SECRET",
      "META_WEBHOOK_VERIFY_TOKEN",
    ])
      vi.stubEnv(key, "test");
    vi.stubEnv("WHATSAPP_SEND_ENABLED", "true");
    vi.stubEnv("WHATSAPP_CAMPAIGN_SEND_ENABLED", "true");
    const sent: any[] = [];
    const p = hindi[eventKey];
    vi.stubGlobal("fetch", async (url: URL | string, init: RequestInit) => {
      if (String(url).includes("/message_templates"))
        return Response.json({
          data: [
            {
              name: p.name,
              language,
              status: "APPROVED",
              category: "MARKETING",
              components: [
                { type: "HEADER", format: "TEXT", text: p.header },
                { type: "BODY", text: p.body },
                { type: "FOOTER", text: p.footer },
                { type: "BUTTONS", buttons: [{ type: "URL", url: p.url, text: p.button }] },
              ],
            },
          ],
        });
      if (!String(url).endsWith("/messages")) throw Error("Unexpected endpoint");
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ messages: [{ id: "wamid.test" }] });
    });
    await ensureWhatsAppDefaults();
    await prisma.whatsAppSetting.update({
      where: { branchId },
      data: { sendEnabled: true, campaignSendEnabled: true, killSwitch: false },
    });
    expect((await getCareReminderOptions(branchId, customerId)).options).toHaveLength(6);
    await expect(sendCareReminder(branchB.id, customerId, input)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(send()).rejects.toMatchObject({ statusCode: 409 });
    const template = await prisma.whatsAppTemplate.findFirstOrThrow({
      where: { branchId, eventKey, languageCode: language },
    });
    await prisma.whatsAppTemplate.update({
      where: { id: template.id },
      data: { localStatus: "approved_confirmed" },
    });
    await prisma.whatsAppTrigger.updateMany({
      where: { branchId, eventKey },
      data: { enabled: true, templateId: template.id },
    });
    await expect(send()).rejects.toMatchObject({ statusCode: 403 });
    await prisma.whatsAppPreference.update({
      where: { customerId },
      data: { marketingConsent: true, consentStatus: "opted_in" },
    });
    await expect(
      sendCareReminder(branchId, customerId, { ...input, language: "en" })
    ).rejects.toMatchObject({ statusCode: 409 });
    await expect(
      sendCareReminder(branchId, customerId, { ...input, body: "altered" })
    ).rejects.toMatchObject({ statusCode: 400 });
    await expect(send()).resolves.toEqual({ queued: true });
    await expect(send()).rejects.toMatchObject({ statusCode: 409 });
    expect(sent).toHaveLength(0);
    await processOutboxBatch("test", 10);
    expect(sent).toHaveLength(1);
    expect(sent[0].template).toMatchObject({ name: p.name, language: { code: "hi" } });
    expect(JSON.stringify(sent[0])).toContain("Customer A");
  });
});

describe("collection day", () => {
  const today = istDateKey(new Date());
  const yesterday = shiftDateKey(today, -1);
  const earlier = shiftDateKey(today, -2);
  const tomorrow = shiftDateKey(today, 1);
  const bill = { items: [{ description: "Frames", unitPrice: 1000, quantity: 1 }] };
  it("counts visit and delivery splits on their own dates and preserves today's entry timestamps", async () => {
    await inBranch(branchA.id, async () => {
      const customerId = customerA.id;
      const sale = await executeTransaction({
        customerId,
        visit: { visitDate: earlier },
        order: { status: "Ready" },
        bill,
        payment: {
          splits: [
            { amount: 100, mode: "Cash" },
            { amount: 200, mode: "UPI" },
          ],
        },
      });
      const orderId = (sale.order as { id: string }).id;
      const billId = (sale.bill as { id: string }).id;
      const linked = await prisma.delivery.create({
        data: { branchId: branchA.id, customerId, orderId, status: "Ready" },
      });
      expect(await getRevenueReport(earlier, earlier)).toMatchObject({
        totalCollection: 300,
        paymentCount: 2,
      });
      expect(await getRevenueReport(today, today)).toMatchObject({ totalCollection: 0 });
      await orderService.updateOrderStatus(orderId, {
        status: "Delivered",
        actualDeliveryDate: yesterday,
        collectPayment: 500,
        splits: [
          { amount: 350, mode: "Card" },
          { amount: 150, mode: "Cash" },
        ],
      });
      expect(await prisma.delivery.findUnique({ where: { id: linked.id } })).toMatchObject({
        actualDeliveryDate: istStartOfDay(yesterday),
      });
      expect(
        (
          await orderService.listOrders({
            dateField: "actualDeliveryDate",
            startDate: yesterday,
            endDate: yesterday,
          })
        ).data
      ).toHaveLength(1);
      expect(
        (await paymentService.listPayments({ startDate: yesterday, endDate: yesterday })).data
      ).toHaveLength(2);
      expect(await getRevenueReport(yesterday, yesterday)).toMatchObject({
        totalCollection: 500,
        paymentCount: 2,
      });
      expect(await dashboard(true)).toMatchObject({ todayCollection: 0 });
      await orderService.collectOrderPayment(orderId, {
        collectPayment: 60,
        collectionDate: yesterday,
      });
      await billService.collectBillPayment(billId, 40, "UPI", undefined, yesterday);
      await orderService.collectOrderPayment(orderId, { collectPayment: 100 });
      expect(await getRevenueReport(yesterday, yesterday)).toMatchObject({
        totalCollection: 600,
        paymentCount: 4,
      });
      expect(await getRevenueReport(today, today)).toMatchObject({
        totalCollection: 100,
        paymentCount: 1,
        totalRevenue: 1000,
      });
      expect(await getRevenueReport(earlier, today)).toMatchObject({ totalCollection: 1000 });
      const records = await prisma.payment.findMany({ where: { billId } });
      expect(records.every((r) => istDateKey(r.createdAt) === today)).toBe(true);
      expect(await prisma.bill.findUnique({ where: { id: billId } })).toMatchObject({
        pendingAmount: 0,
      });
    });
  });
  it("rejects future payments and records an already paid delivery without a second receipt", async () => {
    await inBranch(branchA.id, async () => {
      const customerId = customerA.id;
      const checkout = (visitDate: string) =>
        executeTransaction({
          customerId,
          visit: { visitDate },
          order: { status: "Ready" },
          bill,
          payment: { amount: 1000, mode: "Cash" },
        });
      await expect(checkout(tomorrow)).rejects.toMatchObject({ statusCode: 400 });
      expect(await prisma.visit.count({ where: { customerId } })).toBe(0);
      const sale = await checkout(yesterday);
      const id = (sale.order as { id: string }).id;
      await expect(
        orderService.updateOrderStatus(id, { status: "Delivered", actualDeliveryDate: tomorrow })
      ).rejects.toMatchObject({ statusCode: 400 });
      const result = await orderService.updateOrderStatus(id, {
        status: "Delivered",
        actualDeliveryDate: yesterday,
      });
      expect(result.order.actualDeliveryDate).toEqual(istStartOfDay(yesterday));
      expect(await getRevenueReport(yesterday, yesterday)).toMatchObject({
        totalCollection: 1000,
        paymentCount: 1,
      });
      expect(await getRevenueReport(today, today)).toMatchObject({ totalCollection: 0 });
    });
  });
});

it("links checkout bills to orders even without a visit and rolls back excessive advances", async () => {
  await inBranch(branchA.id, async () => {
    const checkout = (amount: number) =>
      executeTransaction({
        customerId: customerA.id,
        order: { status: "Ready" },
        bill: { items: [{ description: "Test", quantity: 1, unitPrice: 100 }] },
        payment: { amount, mode: "Cash" },
      });
    await expect(checkout(101)).rejects.toThrow("bill total");
    expect(await prisma.order.count()).toBe(0);
    const sale = await checkout(30);
    const orderId = (sale.order as { id: string }).id;
    expect(sale.bill).toMatchObject({ orderId, pendingAmount: 70 });
    const result = await orderService.updateOrderStatus(orderId, {
      status: "Delivered",
      collectPayment: 70,
      splits: [
        { mode: "Cash", amount: 30 },
        { mode: "UPI", amount: 40 },
      ],
    });
    expect(result.payments).toHaveLength(2);
    expect(result.bill?.pendingAmount).toBe(0);
  });
});

it("corrects only the selected branch without subtracting invoice payments twice", async () => {
  const customerId = customerA.id;
  const branchId = branchA.id;
  await prisma.customer.update({ where: { id: customerB.id }, data: { pendingAmount: 999 } });
  await inBranch(branchId, async () => {
    await executeTransaction({
      customerId,
      visit: {},
      bill: { items: [{ description: "Frame", quantity: 1, unitPrice: 500 }] },
      payment: { amount: 150, mode: "Cash" },
    });
    await prisma.bill.create({
      data: {
        branchId,
        customerId,
        billNumber: "cancel",
        totalAmount: 999,
        pendingAmount: 999,
        status: "Cancelled",
      },
    });
    await paymentService.createPayment({ customerId, amount: 30, paymentMode: "Cash" });
    await prisma.customer.update({
      where: { id: customerId },
      data: { pendingAmount: 1, totalVisits: 10, totalSpent: 0 },
    });
    expect(await recalculateCustomerTotals()).toEqual({ total: 1, updated: 1 });
    expect(await prisma.customer.findUniqueOrThrow({ where: { id: customerId } })).toMatchObject({
      totalVisits: 1,
      totalSpent: 500,
      pendingAmount: 320,
    });
    expect(await recalculateCustomerTotals()).toEqual({ total: 1, updated: 0 });
  });
  expect(
    (await prisma.customer.findUniqueOrThrow({ where: { id: customerB.id } })).pendingAmount
  ).toBe(999);
  await expect(recalculateCustomerTotals()).rejects.toThrow("branch scope");
});

it("separates dashboard money from counts, uses the previous calendar month and limits previews", async () => {
  const branchId = branchA.id,
    customerId = customerA.id;
  const now = new Date();
  const [year, month] = istDateKey(now).split("-").map(Number);
  const lastMonth = new Date(Date.UTC(year, month - 1, 0, 12));
  await prisma.bill.createMany({
    data: Array.from({ length: 26 }, (_, i) => ({
      customerId,
      branchId,
      billNumber: "test" + i,
      totalAmount: i === 25 ? 1000 : 80,
      pendingAmount: 40,
      createdAt: i === 25 ? lastMonth : now,
      status: i === 24 ? "Cancelled" : "Active",
    })),
  });
  await prisma.order.createMany({
    data: Array.from({ length: 13 }, () => ({
      customerId,
      branchId,
      status: "Ready",
      deliveryDate: now,
    })),
  });
  await inBranch(branchId, async () => {
    const d = await dashboard(true);
    expect(d).toMatchObject({
      monthSales: 1920,
      salesTrend: "92",
      pendingPayments: 25,
      pendingAmount: 1000,
      dueToday: 13,
    });
    expect(d.todayDeliveries).toHaveLength(10);
    expect(d.pendingBills).toHaveLength(20);
    expect(d.pendingDeliveries[0]).not.toHaveProperty("labRemarks");
    const report = await getReportRows("pending", { page: 1, limit: 50 });
    expect(report).toMatchObject({ total: 25, amount: 1000 });
    expect(report.rows[0]).toMatchObject({
      createdAt: now.toISOString(),
      customer: { name: "Customer A" },
    });
  });
});

it("aggregates only active branches plus the warehouse, including lens grids and empty counts", async () => {
  const coating = "lens" + suffix;
  const branchId = branchA.id;
  const inactive = await prisma.branch.create({
    data: { name: "Closed", code: coating, dbName: coating, isActive: false },
  });
  try {
    const before = await getAllBranchStats(true);
    await seedInventory(branchId, "OPEN", 3);
    await seedInventory(inactive.id, "CLOSED", 4);
    await prisma.inventory.updateMany({ where: { branchId }, data: { sellingPrice: 100 } });
    await prisma.warehouseInventory.create({
      data: { sku: coating, sellingPrice: 200, quantity: 8, location: "warehouse" },
    });
    await prisma.lensStock.create({
      data: { branchId, coating, quantities: { sph: { "0": 2 }, cyl: { "1": 4 } } },
    });
    await prisma.warehouseLensStock.create({
      data: { coating, quantities: { compound: { "0|1": 3 }, sph: {} } },
    });
    const summary = await getAllBranchStats(true);
    expect(summary.totalItems - before.totalItems).toBe(2);
    expect(summary.lowStock - before.lowStock).toBe(1);
    expect(summary.totalValue - before.totalValue).toBe(1900);
    expect(summary.totalLensStock - before.totalLensStock).toBe(9);
    expect(summary.totalLensCoatings - before.totalLensCoatings).toBe(2);
    expect(summary.recentItems).toBeUndefined();
    const full = await getAllBranchStats();
    expect(full.recentItems?.map((x) => x.sku)).toContain(coating);
    expect(full.lowStockItems?.map((x) => x.sku)).toContain("OPEN");
    expect(full.lowStockItems?.map((x) => x.sku)).not.toContain("CLOSED");
  } finally {
    await prisma.warehouseLensStock.deleteMany({ where: { coating } });
    await prisma.lensStock.deleteMany({ where: { coating } });
    await prisma.inventory.deleteMany({ where: { branchId: inactive.id } });
    await prisma.branch.delete({ where: { id: inactive.id } });
  }
});

it("deduplicates trimmed suggestions and counts customer visits in the selected branch", async () => {
  const branchId = branchA.id;
  await prisma.customer.createMany({
    data: [
      { branchId, name: "  Customer A ", city: " Indore ", totalVisits: 1 },
      { branchId, name: "Other", city: "Indore", totalVisits: 2 },
    ],
  });
  await inBranch(branchId, async () => {
    expect(await getCustomerSuggestions()).toEqual({
      names: ["Customer A", "Other"],
      cities: ["Indore"],
    });
    const summary = await getReportRows("customers", { page: 2, limit: 2 });
    expect(summary).toMatchObject({ total: 3, firstVisit: 1, returning: 1 });
    expect(summary.rows).toHaveLength(1);
    expect((await getReportRows("customers", { page: 4, limit: 2 })).rows).toEqual([]);
  });
});

it("isolates portal access, verifies shared numbers and ends replaced or revoked sessions", async () => {
  const { default: express } = await import("express");
  const { default: portal } = await import("../src/routes/portal");
  const { signAccess } = await import("../src/utils/jwt");
  const { errorHandler } = await import("../src/middleware/errorHandler");
  const app = express();
  app.use(express.json(), portal, errorHandler);
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const port = (server.address() as { port: number }).port;
  const owner = await prisma.user.create({
    data: {
      username: "portal" + suffix,
      passwordHash: "disabled",
      branches: { connect: { id: branchA.id } },
      primaryBranchId: branchA.id,
    },
  });
  const auth = signAccess({ sub: owner.id, role: "owner" });
  const request = (path: string, method: string, token = "", body?: object) =>
    fetch("http://127.0.0.1:" + port + path, {
      method,
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: body && JSON.stringify(body),
    });
  const path = "/admin/access/" + customerA.id;
  const { MetaWhatsAppCloudProvider } = await import("../src/whatsapp/meta.provider");
  const send = vi
    .spyOn(MetaWhatsAppCloudProvider.prototype, "sendTemplate")
    .mockImplementation(async () => ({
      providerMessageId: crypto.randomUUID(),
      acceptedAt: new Date(),
      providerStatus: "accepted",
    }));
  const mobile = "9000000001";
  const start = async () => {
    const result = await request("/otp/request", "POST", "", { mobile });
    expect(result.status).toBe(202);
    const body = await result.json();
    expect(Object.keys(body)).toEqual(["challenge"]);
    const code = send.mock.calls.at(-1)![0].bodyParameters[0];
    return { challenge: body.challenge, code };
  };
  const verify = (body: object) => request("/otp/verify", "POST", "", body);
  const select = (selection: string, customerId: string) =>
    request("/otp/select", "POST", "", { selection, customerId });
  const login = async () => {
    const verified = await verify(await start());
    expect(verified.status).toBe(200);
    const { selection, profiles } = await verified.json();
    expect(profiles.map((p: { name: string }) => p.name).sort()).toEqual(["Customer A", "Family"]);
    expect((await select(selection, customerB.id)).status).toBe(401);
    const result = await select(selection, customerA.id);
    expect(result.status).toBe(200);
    expect(result.headers.get("set-cookie")).toContain("HttpOnly");
    expect((await select(selection, customerA.id)).status).toBe(401);
    return (await result.json()).session;
  };
  try {
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    vi.stubEnv("WHATSAPP_SEND_ENABLED", "true");
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchA.id);
    for (const key of [
      "META_ACCESS_TOKEN",
      "META_PHONE_NUMBER_ID",
      "META_WABA_ID",
      "META_APP_SECRET",
      "META_WEBHOOK_VERIFY_TOKEN",
    ])
      vi.stubEnv(key, "test");
    await prisma.whatsAppSetting.create({
      data: { branchId: branchA.id, portalOtpEnabled: true, sendEnabled: true, killSwitch: false },
    });
    const family = await prisma.customer.create({
      data: { branchId: branchB.id, name: "Family", mobile: "+91 90000 00001" },
    });
    expect((await request(path, "POST", signAccess({ sub: owner.id, role: "staff" }))).status).toBe(
      403
    );
    expect((await request("/admin/access/" + customerB.id, "POST", auth)).status).toBe(400);
    expect((await request("/login", "POST", "", {})).status).toBe(404);
    expect((await request("/otp/request", "POST", "", { mobile: "9876543210" })).status).toBe(404);
    expect(send).not.toHaveBeenCalled();
    // Exercise the five-attempt limit separately from the shared number.
    const locked = await (
      await request("/otp/request", "POST", "", { mobile: "9000000002" })
    ).json();
    const lockedCode = send.mock.calls.at(-1)![0].bodyParameters[0];
    for (let i = 0; i < 5; i++)
      expect((await verify({ ...locked, code: "000000" })).status).toBe(401);
    expect((await verify({ ...locked, code: lockedCode })).status).toBe(401);
    const first = await start();
    expect((await select(first.challenge, customerA.id)).status).toBe(401);
    expect((await verify({ ...first, code: "000000" })).status).toBe(401);
    const { selection } = await (await verify(first)).json();
    expect((await verify(first)).status).toBe(401);
    const familyLogin = await select(selection, family.id);
    const { session: familyToken, sessionEnd } = await familyLogin.json();
    const restore = () =>
      fetch("http://127.0.0.1:" + port + "/session", {
        headers: {
          "X-Portal-Restore": "1",
          Cookie: familyLogin.headers.get("set-cookie")!.split(";")[0],
        },
      });
    expect(await (await restore()).json()).toEqual({ session: familyToken, sessionEnd });
    expect(Date.parse(sessionEnd)).toBeGreaterThan(Date.now() + 88 * 86400000);
    expect(await (await request("/me", "GET", familyToken)).json()).toMatchObject({
      profile: { name: "Family" },
    });
    expect((await request("/logout", "POST", familyToken)).status).toBe(200);
    expect((await request("/me", "GET", familyToken)).status).toBe(401);
    expect((await restore()).status).toBe(401);
    const token = await login();
    expect((await request(path, "POST", token)).status).toBe(401);
    expect((await request("/me", "GET", auth)).status).toBe(401);
    expect(
      (await request("/me", "PUT", token, { mobile: "123", city: "X", email: "", address: "" }))
        .status
    ).toBe(400);
    expect(
      (await request("/me", "PUT", token, { city: "Indore", email: "", address: "" })).status
    ).toBe(200);
    await prisma.order.create({
      data: { customerId: customerB.id, branchId: branchB.id, status: "Ready" },
    });
    await request("/admin/offer", "PUT", auth, {
      title: "Winter",
      message: "New frames",
      end: "2099-12-31",
    });
    await prisma.prescription.create({
      data: {
        customerId: customerA.id,
        branchId: branchA.id,
        rightEye: { dv: { sph: 0, cyl: -1 }, nv: { sph: 1 }, pc: { axis: 90 }, secret: "internal" },
        leftEye: { sph: 2 },
        notes: "internal",
      },
    });
    const profile = await request("/me", "GET", token);
    expect(profile.headers.get("cache-control")).toContain("no-store");
    const snapshot = await profile.json();
    expect(JSON.stringify(snapshot)).not.toContain("internal");
    expect(snapshot).toMatchObject({
      prescriptions: [
        {
          rightEye: { dv: { sph: 0, cyl: -1 }, nv: { sph: 1 }, pc: { axis: 90 } },
          leftEye: { single: { sph: 2 } },
        },
      ],
      orders: [],
      profile: { city: "Indore", name: "Customer A" },
      offer: { title: "Winter" },
    });
    expect(
      (
        await request("/admin/offer", "PUT", auth, {
          title: "test",
          message: "test",
          end: "2099-12-31",
          banner: "data:image/svg+xml,bad",
        })
      ).status
    ).toBe(400);
    expect(
      (await request("/enquiries", "POST", token, { customerId: customerB.id, message: "Invalid" }))
        .status
    ).toBe(400);
    const ask = () => request("/enquiries", "POST", token, { message: "When can I collect?" });
    const results = await Promise.all([ask(), ask()]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const other = await prisma.portalEnquiry.create({
      data: { customerId: customerB.id, branchId: branchB.id, message: "Another shop" },
    });
    const inbox = (await (await request("/admin/enquiries", "GET", auth)).json()) as {
      data: { rows: { id: string }[] };
    };
    expect(inbox.data.rows).toHaveLength(1);
    const answer = (id: string) =>
      request("/admin/enquiries/" + id, "PUT", auth, { reply: "Tomorrow" });
    expect((await answer(other.id)).status).toBe(409);
    expect((await answer(inbox.data.rows[0].id)).status).toBe(200);
    expect((await answer(inbox.data.rows[0].id)).status).toBe(409);
    expect(await (await request("/me", "GET", token)).json()).toMatchObject({
      enquiries: [{ reply: "Tomorrow" }],
    });
    expect((await ask()).status).toBe(201);
    expect((await request(path, "POST", auth)).status).toBe(200);
    expect((await request("/me", "GET", token)).status).toBe(401);
    const next = await login();
    await request(path, "DELETE", auth);
    expect((await request("/me", "GET", next)).status).toBe(401);
  } finally {
    send.mockRestore();
    vi.unstubAllEnvs();
    server.close();
    await prisma.user.delete({ where: { id: owner.id } });
  }
});

describe("WhatsApp branch isolation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("does not copy another branch's opt-in when customers share a number", async () => {
    await prisma.customer.update({ where: { id: customerB.id }, data: { mobile: "9000000001" } });
    await prisma.whatsAppPreference.create({
      data: {
        branchId: branchA.id,
        customerId: customerA.id,
        phoneE164: "+919000000001",
        phoneValidationStatus: "valid",
        consentStatus: "opted_in",
        consentSource: "admin",
        transactionalConsent: true,
        marketingConsent: true,
      },
    });
    expect(await checkEligibility(branchA.id, customerA.id, "marketing")).toMatchObject({
      eligible: true,
    });
    expect(await checkEligibility(branchB.id, customerB.id, "marketing")).toMatchObject({
      eligible: false,
      reason: "marketing_consent_missing",
    });
    expect(await checkEligibility(branchB.id, customerB.id, "transactional")).toMatchObject({
      eligible: false,
      reason: "transactional_consent_missing",
    });
    await prisma.whatsAppPreference.update({
      where: { customerId: customerB.id },
      data: {
        consentStatus: "opted_in",
        consentSource: "admin:inherited",
        marketingConsent: true,
        transactionalConsent: true,
      },
    });
    expect(await checkEligibility(branchB.id, customerB.id, "marketing")).toMatchObject({
      eligible: false,
      reason: "marketing_consent_missing",
    });
  });

  it("shares Meta settings but separates queues, activity and replies on the same phone", async () => {
    vi.stubEnv("WHATSAPP_PROVIDER", "mock");
    vi.stubEnv("WHATSAPP_CONFIG_BRANCH_ID", branchA.id);
    const { getStatus } = await import("../src/whatsapp/settings");
    const phoneE164 = "+919000000001";
    const at = new Date(Date.now() - 3000);
    for (const [branch, customer, providerMessageId] of [
      [branchA, customerA, "out-a"],
      [branchB, customerB, "out-b"],
    ] as const) {
      await prisma.whatsAppMessage.create({
        data: {
          branchId: branch.id,
          customerId: customer.id,
          providerMessageId,
          idempotencyKey: providerMessageId,
          phoneE164,
          category: "utility",
          submittedAt: at,
        },
      });
    }
    await prisma.whatsAppOutbox.create({
      data: {
        branchId: branchB.id,
        customerId: customerB.id,
        eventType: "ORDER_READY",
        eventId: "queued-b",
        occurredAt: at,
        entityId: "order-b",
        entityType: "order",
      },
    });
    await recordWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                statuses: [
                  {
                    id: "out-a",
                    status: "delivered",
                    timestamp: String(Math.floor(at.getTime() / 1000)),
                  },
                ],
                messages: [
                  { id: "reply-a", from: phoneE164.slice(1), context: { id: "out-a" } },
                  { id: "ambiguous", from: phoneE164.slice(1) },
                  { id: "wrong-sender", from: "919000000002", context: { id: "out-b" } },
                ],
              },
            },
          ],
        },
      ],
    });
    await processPendingWebhookEvents();
    const a = await getStatus(branchA.id),
      b = await getStatus(branchB.id);
    expect(a.settings.id).toEqual(b.settings.id);
    expect(a.queue.pending).toBe(0);
    expect(b.queue.pending).toBe(1);
    expect((await logPage(branchA.id, { status: "queued" }, 1, 20)).total).toBe(0);
    expect((await logPage(branchB.id, { status: "queued" }, 1, 20)).total).toBe(1);
    expect(
      (await logPage(branchA.id, {}, 1, 20)).data
        .map((m) => ("providerMessageId" in m ? m.providerMessageId : m.status))
        .sort()
    ).toEqual(["out-a", "reply-a"]);
    expect(
      (await logPage(branchB.id, {}, 1, 20)).data
        .map((m) => ("providerMessageId" in m ? m.providerMessageId : m.status))
        .sort()
    ).toEqual(["out-b", "pending"]);
    vi.stubEnv("WHATSAPP_PROVIDER", "meta");
    vi.stubEnv("META_ACCESS_TOKEN", "test-only");
    vi.stubEnv("META_WABA_ID", "12345");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          currency: "INR",
          pricing_analytics: {
            data: [
              {
                data_points: [
                  { end: 123, volume: 100, cost: 10, country: "IN", pricing_category: "UTILITY" },
                ],
              },
            ],
          },
        })
      )
    );
    const { getBillingUsage } = await import("../src/whatsapp/billing");
    expect(await getBillingUsage(branchA.id)).toMatchObject({
      volume: 1,
      priced: 1,
      costMicros: 100000,
    });
    expect(await getBillingUsage(branchB.id)).toMatchObject({
      volume: 0,
      priced: 0,
      costMicros: 0,
      days: [],
    });
  });
});

it("edits the selected branch owner's password without changing another shared owner's login", async () => {
  const { updateBranch } = await import("../src/services/branch.service");
  const { loginUser } = await import("../src/services/auth.service");
  const { updateBranchSchema } = await import("../src/validators/branch.validator");
  const bcrypt = await import("bcrypt");
  const original = "initial-test-only";
  const passwordHash = await bcrypt.hash(original, 4);
  const prefix = "owner-test-" + suffix;
  const makeOwner = (home: Branch) =>
    prisma.user.create({
      data: {
        username: prefix + home.id,
        role: "owner",
        passwordHash,
        primaryBranchId: home.id,
        branches: { connect: [{ id: branchB.id }, { id: branchA.id }] },
      },
    });
  try {
    const first = await makeOwner(branchA);
    const second = await makeOwner(branchB);
    await expect(
      updateBranch(branchA.id, { ownerPassword: "wrong-target", expectedOwnerId: second.id })
    ).rejects.toThrow("owner changed");
    const data = updateBranchSchema.parse({
      ownerPassword: "replacement-test",
      expectedOwnerId: second.id,
    });
    await updateBranch(branchB.id, data);
    expect(
      (await loginUser({ username: second.username, password: "replacement-test" })).branchId
    ).toBe(branchB.id);
    await expect(loginUser({ username: second.username, password: original })).rejects.toThrow(
      "Invalid credentials"
    );
    expect((await loginUser({ username: first.username, password: original })).branchId).toBe(
      branchA.id
    );
    expect(updateBranchSchema.safeParse({ ownerPassword: "       " }).success).toBe(false);
    await expect(
      updateBranch(branchB.id, { ownerUsername: first.username.toUpperCase() })
    ).rejects.toThrow("already exists");
  } finally {
    await prisma.user.deleteMany({ where: { username: { startsWith: prefix } } });
  }
});
