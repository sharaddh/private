import { AppError } from "../middleware/errorHandler";
export type Discount = { mode: "percent" | "amount"; value: number };
export const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export function reduction(base: number, d?: Discount) {
  if (!d) return 0;
  if (
    !["amount", "percent"].includes(d.mode) ||
    !Number.isFinite(d.value) ||
    d.value < 0 ||
    d.value > (d.mode === "percent" ? 100 : base)
  )
    throw new AppError(400, "Discount exceeds the available amount");
  return money(d.mode === "percent" ? (base * d.value) / 100 : d.value);
}
export function priceVisit(
  items: { description: string; quantity: number; unitPrice: number; offer?: Discount }[],
  overall: Discount,
  scheme: number
) {
  const details = [];
  let subtotal = 0,
    lines = 0;
  for (const item of items) {
    if (
      !Number.isInteger(item.quantity) ||
      item.quantity <= 0 ||
      !Number.isFinite(item.unitPrice) ||
      item.unitPrice < 0 ||
      !item.description.trim()
    )
      throw new AppError(400, "Check bill item, quantity and price");
    const gross = money(item.quantity * item.unitPrice);
    subtotal += gross;
    const amount = reduction(gross, item.offer);
    if (amount) {
      details.push({ scope: "item", label: item.description, ...item.offer, amount });
      lines += amount;
    }
  }
  const base = money(subtotal - lines - scheme);
  if (base < 0) throw new AppError(400, "Discounts exceed bill total");
  const amount = reduction(base, overall);
  if (amount) details.push({ scope: "visit", ...overall, amount });
  if (scheme) details.push({ scope: "scheme", amount: scheme });
  return { subtotal: money(subtotal), discount: money(lines + amount + scheme), details };
}
