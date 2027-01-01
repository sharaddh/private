import { collectionInstant } from "./collectionDate";
import type { Prisma } from "@prisma/client";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import { normalizeSplits, recordPayments } from "./paymentSplits";
import { enqueueEventSafely, paymentEventType } from "../whatsapp/events";
import { cancelRemindersForBill } from "../whatsapp/reminders";

type Target =
  { billId: string } | { order: { id: string; customerId: string; visitId: string | null } };
export type Tender = {
  collectionDate?: string;
  collectPayment?: number;
  paymentMode?: string;
  splits?: unknown;
};

export async function collectInTransaction(
  tx: Prisma.TransactionClient,
  target: Target,
  tender: Tender,
  notes: string,
  paymentDate = collectionInstant(tender.collectionDate)
) {
  const branchId = requireBranchId();
  const active = { branchId, status: "Active" };
  const bill =
    "billId" in target
      ? await tx.bill.findFirst({ where: { ...active, id: target.billId } })
      : ((await tx.bill.findFirst({
          where: { ...active, customerId: target.order.customerId, orderId: target.order.id },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })) ??
        (await tx.bill.findFirst({
          where: {
            ...active,
            customerId: target.order.customerId,
            orderId: null,
            visitId: target.order.visitId || target.order.id,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        })));
  if (!bill) throw new AppError(404, "No matching active bill found");
  if (bill.pendingAmount <= 0) throw new AppError(400, "No pending amount on this bill");
  const { rows, total } = normalizeSplits(tender);
  if (total <= 0 || total > bill.pendingAmount)
    throw new AppError(
      400,
      `Collected ₹${total} but only ₹${bill.pendingAmount} is pending on this bill`
    );
  const { customerId, id } = bill;
  // Compare the balance as part of the write so two tills cannot spend the same balance.
  const updated = await tx.bill.updateMany({
    where: {
      ...active,
      id,
      customerId,
      pendingAmount: bill.pendingAmount,
      advancePaid: bill.advancePaid,
      updatedAt: bill.updatedAt,
    },
    data: { advancePaid: { increment: total }, pendingAmount: { decrement: total } },
  });
  if (updated.count !== 1)
    throw new AppError(409, "Bill changed. Check the current balance and try again.");
  const { payments } = await recordPayments(tx, {
    customerId,
    billId: id,
    rows,
    notes,
    branchId,
    paymentDate,
  });
  await tx.customer.update({
    where: { id: customerId, branchId },
    data: { pendingAmount: { decrement: total } },
  });
  return {
    payment: payments[0],
    payments,
    bill: {
      ...bill,
      advancePaid: bill.advancePaid + total,
      pendingAmount: bill.pendingAmount - total,
    },
  };
}

export async function notifyCollection({
  bill,
  payment,
  payments,
}: Awaited<ReturnType<typeof collectInTransaction>>) {
  if (bill.pendingAmount <= 0) await cancelRemindersForBill(bill.id, "bill_settled");
  if (typeof payment?.id === "string")
    await enqueueEventSafely({
      eventType: paymentEventType(bill.pendingAmount),
      entityType: "payment",
      entityId: payment.id,
      customerId: bill.customerId,
      branchId: bill.branchId,
      payload: {
        billId: bill.id,
        paymentId: payment.id,
        amount: payments.reduce((sum, p) => sum + Number(p.amount), 0),
      },
    });
}
