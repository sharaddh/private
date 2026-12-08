import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";
import { paginateFind, prismaDateRange, parseDateRange } from "../utils/pagination";
import { istDateKey } from "../utils/date";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import { restoreStockForOrder, decrementStockForOrder } from "./inventory.service";
import { normalizeSplits, recordPayments, type PaymentSplit } from "./paymentSplits";
import { enqueueEventSafely, paymentEventType } from "../whatsapp/events";
import { cancelRemindersForBill, scheduleRemindersForBill } from "../whatsapp/reminders";
import type { PaginatedResult } from "../types";

interface BillItemInput {
  description: string;
  quantity?: number;
  unitPrice?: number;
}

interface CreateBillData {
  customerId: string;
  visitId?: string;
  items?: BillItemInput[];
  discount?: number;
  tax?: number;
  advancePaid?: number;
  // Ayushman Bharat Scheme fields
  ayushmanApplied?: boolean;
  ayushmanDiscount?: number;
}

interface UpdateBillData {
  items?: BillItemInput[];
  discount?: number;
  tax?: number;
  advancePaid?: number;
  status?: string;
  // Ayushman Bharat Scheme fields
  ayushmanApplied?: boolean;
  ayushmanDiscount?: number;
}

interface BillFilters {
  customerId?: string;
  startDate?: string;
  endDate?: string;
  page?: string;
  limit?: string;
  cursor?: string;
}

interface BillResult {
  id: string;
  billNumber: string;
  customerId: string;
  visitId?: string;
  items: Array<{
    description: string;
    quantity: number;
    unitPrice: number;
    total: number;
  }>;
  stockItems?: Array<{ sku?: string; quantity?: number }>;
  subtotal: number;
  discount: number;
  tax: number;
  advancePaid: number;
  pendingAmount: number;
  totalAmount: number;
  status: string;
  // Ayushman Bharat Scheme fields
  ayushmanApplied?: boolean;
  ayushmanDiscount?: number;
  createdAt: Date;
  updatedAt: Date;
}

function calculateSubtotal(items: BillItemInput[]): number {
  return items.reduce((sum, item) => sum + (item.quantity || 1) * (item.unitPrice || 0), 0);
}

function calculateBillAmounts(
  items: BillItemInput[],
  discount: number,
  tax: number,
  advancePaid: number
): { subtotal: number; totalAmount: number; pendingAmount: number } {
  const subtotal = calculateSubtotal(items);
  const totalAmount = subtotal - discount + tax;
  const pendingAmount = Math.max(0, totalAmount - advancePaid);
  return { subtotal, totalAmount, pendingAmount };
}

const billInclude = {
  customer: { select: { id: true, name: true, mobile: true, customerId: true } },
  items: true,
  stockItems: true,
} as const;

export type BillDb = Prisma.TransactionClient;

/**
 * Reserve the next bill sequence number for the current IST business day.
 *
 * The counter row is incremented by a single `INSERT ... ON CONFLICT DO UPDATE`
 * statement, which PostgreSQL serialises per date key. There is no read-then-
 * write window, so two concurrent checkouts cannot receive the same number.
 *
 * The insert branch seeds from the highest existing `BILL-YYYYMMDD-NNNN` row
 * (legacy bills created before the counter existed), and the conflict branch
 * takes `GREATEST(counter, seededMax) + 1`, so applying this change to a live
 * database never renumbers or collides with existing bills.
 *
 * Numbering scope/format is unchanged: `BILL-YYYYMMDD-NNNN`, one sequence per
 * IST day shared across branches, matching the previous global count.
 */
export async function generateBillNumber(
  db: BillDb = prisma as unknown as BillDb
): Promise<string> {
  const datePart = istDateKey(new Date()).replace(/-/g, "");
  const prefix = `BILL-${datePart}-`;

  const rows = await db.$queryRaw<Array<{ lastNumber: number }>>`
    INSERT INTO "bill_number_counters" ("dateKey", "lastNumber", "updated_at")
    VALUES (
      ${datePart},
      COALESCE((
        SELECT MAX(SUBSTRING("billNumber" FROM 15)::int)
        FROM "bills"
        WHERE "billNumber" LIKE ${`${prefix}%`}
          AND "billNumber" ~ '^BILL-[0-9]{8}-[0-9]+$'
      ), 0) + 1,
      CURRENT_TIMESTAMP
    )
    ON CONFLICT ("dateKey") DO UPDATE
    SET
      "lastNumber" = GREATEST(
        "bill_number_counters"."lastNumber",
        EXCLUDED."lastNumber" - 1
      ) + 1,
      "updated_at" = CURRENT_TIMESTAMP
    RETURNING "lastNumber";
  `;

  const seq = Number(rows[0]?.lastNumber ?? 1);
  return `${prefix}${String(seq).padStart(4, "0")}`;
}

const MAX_BILL_NUMBER_ATTEMPTS = 5;

export async function createBill(
  data: CreateBillData,
  customerId: string,
  visitId?: string
): Promise<BillResult> {
  if (!customerId) {
    throw new AppError(400, "Customer ID is required");
  }

  const resolvedVisitId = visitId || data.visitId;

  if (resolvedVisitId) {
    const existing = await prisma.bill.findFirst({
      where: { visitId: resolvedVisitId, status: { not: "Cancelled" } },
      include: billInclude,
    });
    if (existing) {
      return existing as unknown as BillResult;
    }
  }

  const items = data.items || [];
  let discount = data.discount || 0;
  // Ayushman Bharat Scheme: 50% off on frame, lens and coating line items
  const ayushmanAppliedFlag = Boolean(data.ayushmanApplied);
  let ayushmanDiscountCalc = 0;
  if (ayushmanAppliedFlag) {
    const customer = await prisma.customer.findUnique({
      where: { id: customerId },
      select: { isAyushman: true, abhaNumber: true, ayushmanUsedYear: true },
    });
    if (!customer || !customer.isAyushman || !customer.abhaNumber) {
      throw new AppError(400, "Customer is not enrolled in the Ayushman Bharat Scheme");
    }
    if (customer.ayushmanUsedYear === new Date().getFullYear()) {
      throw new AppError(400, "Customer already used the Ayushman Bharat benefit this year");
    }
    ayushmanDiscountCalc = items
      .filter((it) => {
        const d = (it.description || "").toLowerCase();
        return d.includes("frame") || d.includes("lens") || d.includes("coating");
      })
      .reduce((sum, it) => sum + (it.quantity || 1) * (it.unitPrice || 0) * 0.5, 0);
    discount += ayushmanDiscountCalc;
  }
  const tax = data.tax || 0;
  const advancePaid = data.advancePaid || 0;

  const { subtotal, totalAmount, pendingAmount } = calculateBillAmounts(
    items,
    discount,
    tax,
    advancePaid
  );

  const branchId = requireBranchId();

  let bill: any = null;
  for (let attempt = 0; attempt < MAX_BILL_NUMBER_ATTEMPTS; attempt++) {
    try {
      bill = await prisma.$transaction(async (tx) => {
        const billNumber = await generateBillNumber(tx);
        const created = await tx.bill.create({
          data: {
            billNumber,
            customerId,
            visitId: resolvedVisitId,
            branchId,
            items: {
              create: items.map((it) => ({
                description: it.description,
                quantity: it.quantity || 1,
                unitPrice: it.unitPrice || 0,
                total: (it.quantity || 1) * (it.unitPrice || 0),
              })),
            },
            subtotal,
            discount,
            tax,
            advancePaid,
            pendingAmount,
            totalAmount,
            status: "Active",
            ...(ayushmanAppliedFlag
              ? { ayushmanApplied: true, ayushmanDiscount: ayushmanDiscountCalc }
              : {}),
          },
          include: billInclude,
        });

        await tx.customer.update({
          where: { id: customerId },
          data: {
            totalSpent: { increment: totalAmount },
            pendingAmount: { increment: pendingAmount },
            ...(ayushmanAppliedFlag && ayushmanDiscountCalc > 0
              ? {
                  ayushmanLastUsedAt: new Date(),
                  ayushmanUsedYear: new Date().getFullYear(),
                  isAyushman: true,
                }
              : {}),
          },
        });

        return created;
      });
      break;
    } catch (err: any) {
      const isCollision = err && typeof err === "object" && err.code === "P2002";
      if (!isCollision || attempt === MAX_BILL_NUMBER_ATTEMPTS - 1) {
        throw err;
      }
    }
  }

  if (!bill) {
    throw new AppError(500, "Bill could not be created");
  }

  await scheduleRemindersForBill(branchId, bill.id);
  await enqueueEventSafely({
    eventType: "INVOICE_GENERATED",
    entityType: "invoice",
    entityId: bill.id,
    customerId: bill.customerId,
    branchId,
    payload: { billId: bill.id, billNumber: bill.billNumber },
  });

  return bill as unknown as BillResult;
}

export async function updateBill(billId: string, updates: UpdateBillData): Promise<BillResult> {
  const branchId = requireBranchId();
  let oldStatus = "";

  const bill = await prisma.$transaction(async (tx) => {
    const existing = await tx.bill.findFirst({
      where: { id: billId, branchId },
      include: billInclude,
    });
    if (!existing) {
      throw new AppError(404, "Bill not found");
    }

    const oldTotal = existing.totalAmount || 0;
    const oldPending = existing.pendingAmount || 0;
    oldStatus = existing.status;

    const items =
      updates.items ||
      (existing.items as Array<{ description: string; quantity: number; unitPrice: number }>).map(
        (it) => ({
          description: it.description,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
        })
      );
    const discount = updates.discount !== undefined ? updates.discount : existing.discount;
    const tax = updates.tax !== undefined ? updates.tax : existing.tax;
    const advancePaid =
      updates.advancePaid !== undefined ? updates.advancePaid : existing.advancePaid;

    const { subtotal, totalAmount, pendingAmount } = calculateBillAmounts(
      items,
      discount,
      tax,
      advancePaid
    );

    const newStatus = updates.status || existing.status;

    if (updates.items) {
      const newItems = items.map((it: BillItemInput) => ({
        description: it.description,
        quantity: it.quantity || 1,
        unitPrice: it.unitPrice || 0,
        total: (it.quantity || 1) * (it.unitPrice || 0),
      }));
      await tx.billItem.deleteMany({ where: { billId } });
      await tx.billItem.createMany({
        data: newItems.map((it) => ({ ...it, billId })),
      });
    }

    // Claim the transition atomically against the status we read. A concurrent
    // cancel and reactivation cannot both win, so stock is restored/decremented
    // exactly once for the request that actually changed the status.
    const claimed = await tx.bill.updateMany({
      where: { id: billId, branchId, status: oldStatus },
      data: {
        discount,
        tax,
        advancePaid,
        subtotal,
        totalAmount,
        pendingAmount,
        status: newStatus,
      } as any,
    });
    if (claimed.count === 0) {
      throw new AppError(409, "Bill was updated concurrently; refresh and retry");
    }

    if (oldStatus !== newStatus && existing.stockItems && existing.stockItems.length > 0) {
      const stockItems = existing.stockItems as Array<{ sku?: string; quantity?: number }>;
      if (newStatus === "Cancelled") {
        await restoreStockForOrder({ stockItems }, tx, branchId);
      } else if (oldStatus === "Cancelled") {
        await decrementStockForOrder({ stockItems }, tx, branchId);
      }
    }

    const totalDiff = totalAmount - oldTotal;
    const pendingDiff = pendingAmount - oldPending;

    const customerData: Record<string, unknown> = {};
    if (Math.abs(totalDiff) > 0.01) customerData.totalSpent = { increment: totalDiff };
    if (Math.abs(pendingDiff) > 0.01) customerData.pendingAmount = { increment: pendingDiff };

    if (Object.keys(customerData).length > 0) {
      await tx.customer.update({ where: { id: existing.customerId }, data: customerData });
    }

    const fresh = await tx.bill.findFirst({
      where: { id: billId, branchId },
      include: billInclude,
    });
    if (!fresh) {
      throw new AppError(404, "Bill not found");
    }
    return fresh;
  });

  const newStatus = bill.status;
  if (newStatus === "Cancelled" || bill.pendingAmount <= 0) {
    await cancelRemindersForBill(
      bill.id,
      newStatus === "Cancelled" ? "bill_cancelled" : "bill_settled"
    );
  } else if (oldStatus === "Cancelled" && newStatus !== "Cancelled") {
    await scheduleRemindersForBill(bill.branchId, bill.id);
  }

  return bill as unknown as BillResult;
}

export async function collectBillPayment(
  billId: string,
  amount: number,
  paymentMode: string,
  splits?: unknown
): Promise<{ payment: unknown; bill: unknown; payments?: unknown[] }> {
  const bill = await prisma.bill.findUnique({ where: { id: billId } });
  if (!bill) {
    throw new AppError(404, "Bill not found");
  }
  if (bill.pendingAmount <= 0) {
    throw new AppError(400, "No pending amount on this bill");
  }

  const normalized = normalizeSplits({ amount, paymentMode, splits });
  let rows: PaymentSplit[];
  if (normalized.usedSplits) {
    // A split is rejected rather than truncated, so staff can never believe they
    // collected more than was recorded.
    if (normalized.total > bill.pendingAmount) {
      throw new AppError(
        400,
        `Collected ₹${normalized.total} but only ₹${bill.pendingAmount} is pending on this bill`
      );
    }
    rows = normalized.rows;
  } else {
    // Unchanged legacy behaviour: the typed `amount` is capped silently.
    const actualCollect = Math.min(amount, bill.pendingAmount);
    rows = normalized.rows.map((row) => ({ ...row, amount: actualCollect }));
  }

  const collected = rows.reduce((sum, row) => sum + row.amount, 0);
  const newAdvancePaid = (bill.advancePaid || 0) + collected;
  const newPending = Math.max(0, (bill.totalAmount || 0) - newAdvancePaid);

  const { payments, bill: updatedBill } = await prisma.$transaction(async (tx) => {
    const written = await recordPayments(tx, {
      customerId: bill.customerId,
      billId: bill.id,
      rows,
      notes: "Payment collected",
      branchId: requireBranchId(),
    });
    const ub = await tx.bill.update({
      where: { id: billId },
      data: { advancePaid: newAdvancePaid, pendingAmount: newPending },
    });
    await tx.customer.update({
      where: { id: bill.customerId },
      data: { pendingAmount: { decrement: collected } },
    });
    return { payments: written.payments, bill: ub };
  });

  if (newPending <= 0) {
    await cancelRemindersForBill(bill.id, "bill_settled");
  }
  const firstPayment = payments[0] as { id?: string } | undefined;
  if (firstPayment?.id) {
    await enqueueEventSafely({
      eventType: paymentEventType(newPending),
      entityType: "payment",
      entityId: firstPayment.id,
      customerId: bill.customerId,
      branchId: bill.branchId,
      payload: {
        billId: bill.id,
        paymentId: firstPayment.id,
        amount: collected,
      },
    });
  }

  return { payment: payments[0], payments, bill: updatedBill };
}

export async function deleteBill(billId: string): Promise<void> {
  const branchId = requireBranchId();
  const bill = await prisma.bill.findFirst({
    where: { id: billId, branchId },
    include: { stockItems: true },
  });
  if (!bill) {
    throw new AppError(404, "Bill not found");
  }

  await cancelRemindersForBill(bill.id, "bill_deleted");

  await prisma.$transaction(async (tx) => {
    // Remove RESTRICT children, then claim the delete. Only the transaction
    // that actually removes the bill row restores stock, so a double-delete
    // cannot restore inventory twice.
    await tx.billItem.deleteMany({ where: { billId } });
    await tx.billStockItem.deleteMany({ where: { billId } });

    const claimed = await tx.bill.deleteMany({ where: { id: billId, branchId } });
    if (claimed.count === 0) {
      throw new AppError(404, "Bill not found");
    }

    if (
      Array.isArray(bill.stockItems) &&
      (bill.stockItems as unknown as Array<{ sku?: string; quantity?: number }>).length > 0
    ) {
      const stockItems = bill.stockItems as unknown as Array<{ sku?: string; quantity?: number }>;
      await restoreStockForOrder({ stockItems }, tx, branchId);
    }

    await tx.customer.update({
      where: { id: bill.customerId },
      data: {
        totalSpent: { decrement: bill.totalAmount || 0 },
        pendingAmount: { decrement: bill.pendingAmount || 0 },
      },
    });
  });
}

export async function getBillById(billId: string): Promise<BillResult> {
  const bill = await prisma.bill.findUnique({
    where: { id: billId },
    include: billInclude,
  });
  if (!bill) {
    throw new AppError(404, "Bill not found");
  }
  return bill as unknown as BillResult;
}

export async function listBills(filters: BillFilters): Promise<PaginatedResult<BillResult>> {
  const where: Record<string, unknown> = { branchId: requireBranchId() };

  if (filters.customerId) {
    where.customerId = filters.customerId;
  }

  const { start, end } = parseDateRange({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  const dateRange = prismaDateRange("createdAt", start, end);
  if (dateRange) {
    Object.assign(where, dateRange);
  }

  return paginateFind(
    (args) => prisma.bill.findMany({ ...args, include: billInclude }),
    (w) => prisma.bill.count({ where: w }),
    { page: filters.page, limit: filters.limit, cursor: filters.cursor },
    { where, orderBy: { createdAt: "desc" } }
  ) as unknown as Promise<PaginatedResult<BillResult>>;
}
