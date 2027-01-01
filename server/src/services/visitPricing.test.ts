import { describe, expect, it } from "vitest";
import { priceVisit, reduction } from "./visitPricing";
describe("counter discounts", () => {
  it("discounts the whole line, then the remaining visit", () => {
    const result = priceVisit(
      [
        {
          description: "Frame",
          quantity: 2,
          unitPrice: 500,
          offer: { mode: "percent", value: 10 },
        },
        {
          description: "Lens",
          quantity: 1,
          unitPrice: 2000,
          offer: { mode: "amount", value: 200 },
        },
      ],
      { mode: "percent", value: 10 },
      0
    );
    expect(result.discount).toBe(570);
    expect(result.details.map((d) => d.amount)).toEqual([100, 200, 270]);
  });
  it("reserves scheme discounts before the overall percentage", () => {
    expect(
      priceVisit(
        [{ description: "Lens", quantity: 1, unitPrice: 1000 }],
        { mode: "percent", value: 10 },
        500
      ).discount
    ).toBe(550);
  });
  it("rejects discounts above the available balance", () => {
    expect(() => reduction(100, { mode: "amount", value: 101 })).toThrow();
    expect(() => reduction(100, { mode: "percent", value: 101 })).toThrow();
    expect(() => reduction(100, { mode: "amount", value: -10 })).toThrow();
  });
});
