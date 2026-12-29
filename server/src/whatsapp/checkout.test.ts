import { beforeEach, expect, it, vi } from "vitest";
import { notifyCheckoutBill } from "./checkout";
import { enqueueEventSafely } from "./events";
import { scheduleRemindersForBill } from "./reminders";
vi.mock("./events", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./events")>()),
  enqueueEventSafely: vi.fn(),
}));
vi.mock("./reminders", () => ({ scheduleRemindersForBill: vi.fn(async () => 2) }));
beforeEach(() => vi.clearAllMocks());
const bill = {
  branchId: "store",
  customerId: "customer",
  orderId: "order",
  id: "bill",
  billNumber: "KMJ-01",
  advancePaid: 250,
  pendingAmount: 650,
};
it("queues a single receipt for a split payment, an invoice and reminders", async () => {
  await notifyCheckoutBill(bill, "payment");
  expect(scheduleRemindersForBill).toHaveBeenCalledWith("store", "bill");
  expect(enqueueEventSafely).toHaveBeenCalledTimes(2);
  expect(enqueueEventSafely).toHaveBeenCalledWith(
    expect.objectContaining({ eventType: "INVOICE_GENERATED", entityId: "bill" })
  );
  expect(enqueueEventSafely).toHaveBeenCalledWith(
    expect.objectContaining({
      eventType: "PAYMENT_PARTIALLY_RECEIVED",
      entityId: "payment",
      payload: { amount: 250, paymentId: "payment", billId: "bill" },
    })
  );
});
it("does not send a receipt without a payment", async () => {
  await notifyCheckoutBill({ ...bill, advancePaid: 0 });
  expect(enqueueEventSafely).toHaveBeenCalledTimes(1);
});
it("does not schedule reminders for settled bills", async () => {
  await notifyCheckoutBill({ ...bill, pendingAmount: 0 });
  expect(scheduleRemindersForBill).not.toHaveBeenCalled();
  expect(enqueueEventSafely).toHaveBeenCalledWith(
    expect.objectContaining({ eventType: "PAYMENT_RECEIVED" })
  );
});
