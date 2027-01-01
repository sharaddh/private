import { deliveredBalance } from "./deliveredBalance";
import { money, reduction, type Discount } from "./visitPricing";
import { prisma } from "../db/prisma";
import { Prisma } from "@prisma/client";
import { paginateFind, prismaDateRange, parseDateRange } from "../utils/pagination";
import { istDateKey } from "../utils/date";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import { restoreStockForOrder, decrementStockForOrder } from "./inventory.service";
import { collectInTransaction, notifyCollection } from "./collection";
import { notifyCheckoutBill } from "../whatsapp/checkout";
import { cancelRemindersForBill, scheduleRemindersForBill } from "../whatsapp/reminders";
import type { PaginatedResult } from "../types";

interface BillItemInput {
  description: string;
  quantity?: number;
  unitPrice?: number;
}

interface CreateBillData {
  pickupDiscount?: Discount;
  orderId?: string;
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
  pickupOffer?: Discount & { updatedAt: string };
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
  billId?: string;
  search?: string;
  payment?: string;
  sort?: string;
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

  const branchId = requireBranchId();
  const resolvedVisitId = visitId || data.visitId;
  if (data.orderId) {
    const linked = await prisma.order.findFirst({
      where: { id: data.orderId, customerId, branchId },
    });
    if (!linked || (linked.visitId || undefined) !== resolvedVisitId)
      throw new AppError(409, "Order and visit do not match this customer");
  }
  if (
    resolvedVisitId &&
    !(await prisma.visit.findFirst({
      where: { id: resolvedVisitId, customerId, branchId },
      select: { id: true },
    }))
  )
    throw new AppError(404, "Visit not found for this customer");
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

  const pickupDetails = data.pickupDiscount ? reduction(subtotal, data.pickupDiscount) : 0;
  if (data.pickupDiscount && (!data.orderId || pickupDetails !== discount || ayushmanAppliedFlag))
    throw new AppError(400, "Check pickup discount");
  let bill: any = null;
  for (let attempt = 0; attempt < MAX_BILL_NUMBER_ATTEMPTS; attempt++) {
    try {
      bill = await prisma.$transaction(async (tx) => {
        // Serialize duplicate submissions on the same customer before checking the link.
        if (resolvedVisitId || data.orderId) {
          await tx.$queryRaw`SELECT "_id" FROM customers WHERE "_id" = ${customerId} AND "branchId" = ${branchId} FOR UPDATE`;
          const existing = await tx.bill.findFirst({
            where: {
              customerId,
              branchId,
              status: "Active",
              ...(resolvedVisitId ? { visitId: resolvedVisitId } : { orderId: data.orderId }),
            },
            include: billInclude,
          });
          if (existing) {
            if (data.orderId && existing.orderId && existing.orderId !== data.orderId)
              throw new AppError(409, "This visit already has a bill for another order");
            return { bill: existing, existing: true };
          }
        }
        const billNumber = await generateBillNumber(tx);
        const created = await tx.bill.create({
          data: {
            billNumber,
            ...(pickupDetails
              ? {
                  discountDetails: [
                    { scope: "pickup", ...data.pickupDiscount, amount: pickupDetails },
                  ],
                }
              : {}),
            customerId,
            visitId: resolvedVisitId,
            orderId: data.orderId,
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

        return { bill: created, existing: false };
      });
      if (bill.existing) return bill.bill;
      bill = bill.bill;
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

  await notifyCheckoutBill(bill);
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
    const offer = updates.pickupOffer;
    let discount = updates.discount !== undefined ? updates.discount : existing.discount;
    const history = Array.isArray(existing.discountDetails) ? existing.discountDetails : [];
    if (offer) {
      if (
        existing.status !== "Active" ||
        existing.updatedAt.toISOString() !== offer.updatedAt ||
        Object.keys(updates).length !== 1
      )
        throw new AppError(409, "Bill changed. Reload before applying discount.");
      const amount = reduction(existing.pendingAmount, offer);
      if (!amount) throw new AppError(400, "Enter a positive discount");
      if (!history.length && discount) history.push({ scope: "visit", amount: discount });
      history.push({ scope: "pickup", mode: offer.mode, value: offer.value, amount });
      discount = money(discount + amount);
    }
    const tax = updates.tax !== undefined ? updates.tax : existing.tax;
    const advancePaid =
      updates.advancePaid !== undefined ? updates.advancePaid : existing.advancePaid;

    const { subtotal, totalAmount, pendingAmount } = calculateBillAmounts(
      items,
      discount,
      tax,
      advancePaid
    );

    if (discount < 0 || totalAmount < advancePaid - 0.001)
      throw new AppError(400, "Discount exceeds remaining balance");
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
      where: { id: billId, branchId, status: oldStatus, updatedAt: existing.updatedAt },
      data: {
        discount,
        ...(offer
          ? { discountDetails: history }
          : discount !== existing.discount
            ? { discountDetails: Prisma.DbNull }
            : {}),
        tax,
        advancePaid,
        subtotal,
        totalAmount: money(totalAmount),
        pendingAmount: money(pendingAmount),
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
    if (Math.abs(totalDiff) >= 0.005) customerData.totalSpent = { increment: totalDiff };
    if (Math.abs(pendingDiff) >= 0.005) customerData.pendingAmount = { increment: pendingDiff };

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
  splits?: unknown,
  collectionDate?: string
): Promise<{ payment: unknown; bill: unknown; payments?: unknown[] }> {
  const receipt = await prisma.$transaction((tx) =>
    collectInTransaction(
      tx,
      { billId },
      { collectPayment: amount, paymentMode, splits, collectionDate },
      "Payment collected"
    )
  );
  await notifyCollection(receipt);
  return receipt;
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

  if (filters.billId) where.id = filters.billId;
  if (filters.payment === "delivered-due")
    Object.assign(where, deliveredBalance(requireBranchId()));
  if (filters.payment === "cancelled") where.status = "Cancelled";
  if (filters.payment === "paid" || filters.payment === "due") {
    where.status = "Active";
    where.pendingAmount = filters.payment === "paid" ? { lte: 0 } : { gt: 0 };
  }
  const query = filters.search?.trim().slice(0, 100);
  if (query) {
    const contains = (value: string) => ({
      contains: value.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive",
    });
    const digits = query.replace(/\D/g, "");
    const phone = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
    where.OR = [
      { billNumber: contains(query) },
      { customer: { name: contains(query) } },
      { customer: { customerId: contains(query) } },
      ...(phone && /^[+()\d\s-]+$/.test(query) ? [{ customer: { mobile: contains(phone) } }] : []),
    ];
  }
  const sorts: Record<string, Prisma.BillOrderByWithRelationInput> = {
    oldest: { createdAt: "asc" },
    total: { totalAmount: "desc" },
    due: { pendingAmount: "desc" },
    subtotal: { subtotal: "desc" },
    name: { customer: { name: "asc" } },
    number: { billNumber: "asc" },
  };
  const sort =
    filters.sort && Object.prototype.hasOwnProperty.call(sorts, filters.sort)
      ? sorts[filters.sort]
      : { createdAt: "desc" as const };

  const { start, end } = parseDateRange({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  const dateRange = prismaDateRange("createdAt", start, end);
  if (dateRange) {
    Object.assign(where, dateRange);
  }

  return paginateFind(
    (args) =>
      prisma.bill.findMany({
        ...args,
        include: filters.customerId
          ? {
              ...billInclude,
              payments: {
                where: { branchId: requireBranchId(), customerId: filters.customerId },
                select: { id: true, amount: true, paymentMode: true, paymentDate: true },
                orderBy: { paymentDate: "desc" },
              },
            }
          : billInclude,
      }),
    (w) => prisma.bill.count({ where: w }),
    { page: filters.page, limit: filters.limit, cursor: filters.cursor },
    { where, orderBy: [sort, { id: "desc" }] }
  ) as unknown as Promise<PaginatedResult<BillResult>>;
}
