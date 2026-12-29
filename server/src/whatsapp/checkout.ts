import type { Bill } from "@prisma/client";
import { logger } from "../utils/logger";
import { enqueueEventSafely, paymentEventType } from "./events";
import { scheduleRemindersForBill } from "./reminders";

export type CheckoutBill = Pick<
  Bill,
  "id" | "billNumber" | "customerId" | "branchId" | "advancePaid" | "pendingAmount" | "orderId"
>;

// Run after commit. A split payment is one receipt for the total collected.
// Give the order confirmation a head start when checkout creates all three.
export async function notifyCheckoutBill(bill: CheckoutBill, paymentId?: string) {
  const { branchId, customerId, id: billId, billNumber, advancePaid, pendingAmount } = bill;
  const delay = bill.orderId ? 15000 : 0;
  const availableAt = (ms: number) => new Date(Date.now() + ms);
  await Promise.all([
    pendingAmount > 0 &&
      scheduleRemindersForBill(branchId, billId).catch(() =>
        logger.warn("Unable to schedule checkout reminders", { billId })
      ),
    enqueueEventSafely({
      branchId,
      customerId,
      eventType: "INVOICE_GENERATED",
      entityType: "invoice",
      entityId: billId,
      availableAt: availableAt(delay),
      payload: { billId, billNumber },
    }),
    advancePaid > 0 &&
      enqueueEventSafely({
        branchId,
        customerId,
        eventType: paymentEventType(pendingAmount),
        entityType: "payment",
        entityId: paymentId ?? "advance:" + billId,
        availableAt: availableAt(delay + 5000),
        payload: { billId, paymentId, amount: advancePaid },
      }),
  ]);
}
