import { Payment } from "../models/payment";
import { prisma } from "../db/prisma";
import { paginateFind, prismaDateRange, parseDateRange } from "../utils/pagination";
import { AppError } from "../middleware/errorHandler";
import { requireBranchId } from "../utils/scope";
import { enqueueEventSafely, paymentEventType } from "../whatsapp/events";
import { cancelRemindersForBill } from "../whatsapp/reminders";
import type { PaginatedResult } from "../types";
import type { Prisma } from "@prisma/client";

interface CreatePaymentData {
  customerId: string;
  billId?: string;
  amount: number;
  paymentMode?: string;
  paymentDate?: string;
  notes?: string;
}

interface UpdatePaymentData {
  amount?: number;
  paymentMode?: string;
  paymentDate?: string;
  notes?: string;
}

interface PaymentFilters {
  customerId?: string;
  billId?: string;
  startDate?: string;
  endDate?: string;
  page?: string;
  limit?: string;
  cursor?: string;
}

interface PaymentResult {
  id: string;
  customerId: string;
  billId?: string;
  amount: number;
  paymentMode: string;
  paymentDate: Date;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

async function adjustBalances(
  tx: Prisma.TransactionClient,
  payment: { branchId: string; billId?: string | null; customerId: string },
  amount: number
) {
  const { branchId, billId, customerId } = payment;
  let pending: number | undefined;
  if (billId) {
    const changed = await tx.bill.updateMany({
      where: {
        id: billId,
        branchId,
        customerId,
        status: "Active",
        ...(amount > 0 ? { pendingAmount: { gte: amount } } : { advancePaid: { gte: -amount } }),
      },
      data: { pendingAmount: { decrement: amount }, advancePaid: { increment: amount } },
    });
    if (changed.count !== 1)
      throw new AppError(409, "Check the customer's bill and current balance");
    pending = (await tx.bill.findUniqueOrThrow({ where: { id: billId } })).pendingAmount;
  }
  const changed = await tx.customer.updateMany({
    where: { id: customerId, branchId },
    data: { pendingAmount: { decrement: amount } },
  });
  if (changed.count !== 1) throw new AppError(404, "Customer not found");
  return pending;
}

export async function createPayment(data: CreatePaymentData): Promise<PaymentResult> {
  if (!data.customerId || !(data.amount > 0))
    throw new AppError(400, "Customer and positive payment amount required");
  const branchId = requireBranchId();
  const { payment, pending } = await prisma.$transaction(async (tx) => {
    const pending = await adjustBalances(tx, { ...data, branchId }, data.amount);
    const payment = await tx.payment.create({
      data: {
        customerId: data.customerId,
        branchId,
        billId: data.billId || null,
        amount: data.amount,
        paymentMode: data.paymentMode || "Cash",
        paymentDate: data.paymentDate ? new Date(data.paymentDate) : new Date(),
        notes: data.notes,
      },
    });
    return { pending, payment };
  });
  if (payment.billId && pending === 0) await cancelRemindersForBill(payment.billId, "bill_settled");
  if (payment.billId)
    await enqueueEventSafely({
      eventType: paymentEventType(pending ?? 0),
      entityType: "payment",
      entityId: payment.id,
      customerId: data.customerId,
      branchId,
      payload: { billId: data.billId, paymentId: payment.id, amount: data.amount },
    });
  return payment as unknown as PaymentResult;
}

export async function updatePayment(
  paymentId: string,
  updates: UpdatePaymentData
): Promise<PaymentResult> {
  const branchId = requireBranchId();
  const { updated, pending } = await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({ where: { id: paymentId, branchId } });
    if (!payment) throw new AppError(404, "Payment not found");
    const amount = updates.amount ?? payment.amount;
    if (!(amount > 0)) throw new AppError(400, "Payment amount must be positive");
    const diff = amount - payment.amount;
    let notes = updates.notes ?? payment.notes;
    if (diff !== 0)
      notes = [notes, `Amount changed from ₹${payment.amount} to ₹${amount}`]
        .filter(Boolean)
        .join(" | ");
    const claimed = await tx.payment.updateMany({
      where: { id: paymentId, branchId, amount: payment.amount, updatedAt: payment.updatedAt },
      data: {
        amount,
        paymentMode: updates.paymentMode,
        paymentDate: updates.paymentDate ? new Date(updates.paymentDate) : undefined,
        notes,
      },
    });
    if (!claimed.count) throw new AppError(409, "Payment changed. Refresh and try again.");
    const pending = diff !== 0 ? await adjustBalances(tx, payment, diff) : undefined;
    const updated = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    return { updated, pending };
  });
  if (updated.billId && pending === 0) await cancelRemindersForBill(updated.billId, "bill_settled");
  return updated as unknown as PaymentResult;
}

export async function deletePayment(paymentId: string): Promise<void> {
  const branchId = requireBranchId();
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({ where: { id: paymentId, branchId } });
    if (!payment) throw new AppError(404, "Payment not found");
    const removed = await tx.payment.deleteMany({
      where: { id: paymentId, branchId, amount: payment.amount, updatedAt: payment.updatedAt },
    });
    if (!removed.count) throw new AppError(409, "Payment changed. Refresh and try again.");
    await adjustBalances(tx, payment, -payment.amount);
  });
}

export async function listPayments(
  filters: PaymentFilters
): Promise<PaginatedResult<PaymentResult>> {
  const where: Record<string, unknown> = { branchId: requireBranchId() };

  if (filters.customerId) {
    where.customerId = filters.customerId;
  }
  if (filters.billId) {
    where.billId = filters.billId;
  }

  const { start, end } = parseDateRange({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  const dateRange = prismaDateRange("paymentDate", start, end);
  if (dateRange) {
    Object.assign(where, dateRange);
  }

  return paginateFind(
    (args) => Payment.findMany(args),
    (w) => Payment.count({ where: w }),
    { page: filters.page, limit: filters.limit, cursor: filters.cursor },
    {
      where,
      include: {
        customer: { select: { name: true, mobile: true, customerId: true } },
        bill: { select: { billNumber: true } },
      },
      orderBy: [{ paymentDate: "desc" }, { id: "desc" }],
    }
  ) as Promise<PaginatedResult<PaymentResult>>;
}
