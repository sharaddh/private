import { expect, it } from "vitest";
import { createVisitSchema, updateVisitSchema } from "./visit.validator";
import { transactionSchema } from "./workspace.validator";

it("accepts calendar dates and ISO visit timestamps", () => {
  expect(updateVisitSchema.parse({ visitDate: "2026-12-29" }).visitDate).toEqual(
    new Date("2026-12-29T00:00:00Z")
  );
  expect(
    createVisitSchema.parse({ customerId: "customer", visitDate: "2026-12-29T12:00:00+05:30" })
      .visitDate
  ).toEqual(new Date("2026-12-29T06:30:00Z"));
});

it.each(["2026-02-29", "invalid"])("rejects %s before writing a visit or checkout", (visitDate) => {
  expect(createVisitSchema.safeParse({ customerId: "customer", visitDate }).success).toBe(false);
  expect(updateVisitSchema.safeParse({ visitDate }).success).toBe(false);
  expect(transactionSchema.safeParse({ visit: { visitDate } }).success).toBe(false);
});
it("checkout binds the prescription and order to the saved visit", () => {
  const input = transactionSchema.parse({
    customerId: "customer",
    visit: { visitType: "new" },
    prescription: { visitId: "old", customerId: "old", branchId: "other", pd: "65" },
    order: { branchId: "other", visitId: "old", status: "Delivered", frameBrand: "Test" },
  });
  expect(input.order).toEqual({ frameBrand: "Test" });
  expect(input.prescription).toEqual({ pd: "65" });
});
it("checks order quantities, expiry dates, delivery and bill amounts", () => {
  for (const body of [
    { order: { stockItems: [{ sku: "SKU", quantity: -1 }] } },
    { order: { extraFrames: [{ price: -1 }] } },
    { bill: { items: [{ quantity: 1.5, description: "Frame", unitPrice: 100 }] } },
    { order: { lensDetails: [{ brand: "A", eye: "Left", design: "", expiry: "2027-02-29" }] } },
    { delivery: { expectedDeliveryDate: "not-a-date" } },
  ]) {
    expect(transactionSchema.safeParse(body).success).toBe(false);
  }
});
