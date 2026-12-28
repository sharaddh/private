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
