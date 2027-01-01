export interface BillingUsage {
  branchId: string;
  priced: number;
  accountKey: string;
  currency: string;
  asOf: number;
  start: number;
  costMicros: number;
  volume: number;
  india: Record<'utility' | 'marketing', { paid: number; costMicros: number }>;
  days: { end: number; costMicros: number }[];
}

export interface Snapshot {
  asOf: number;
  balanceMicros: number;
  baselineMicros: number;
}

// A new daily report may include more charges for the same partial day.
// Compare that bucket and later ones only, so older days expiring from the
// rolling report cannot look like a credit.
function costSinceDay(usage: BillingUsage, asOf: number) {
  return usage.days.reduce((sum, day) => sum + (day.end > asOf ? day.costMicros : 0), 0);
}

export function snapshot(usage: BillingUsage, balanceMicros: number): Snapshot {
  return { asOf: usage.asOf, balanceMicros, baselineMicros: costSinceDay(usage, usage.asOf) };
}

export function remaining(usage: BillingUsage, saved: Snapshot): number | null {
  if (
    ![saved?.asOf, saved?.balanceMicros, saved?.baselineMicros].every(
      (n) => Number.isSafeInteger(n) && n >= 0
    ) ||
    saved.asOf > usage.asOf ||
    saved.asOf < usage.start + 86400
  )
    return null;
  const change = costSinceDay(usage, saved.asOf) - saved.baselineMicros;
  if (change < 0) return null;
  return Math.max(0, saved.balanceMicros - change);
}

export function parseMoney(input: string, decimals = 2): number | null {
  const raw = input.trim();
  if (!/^\d{1,9}(?:\.\d{1,6})?$/.test(raw)) return null;
  const [units, fraction = ''] = raw.split('.');
  if (fraction.length > decimals) return null;
  return Number(units) * 1_000_000 + Number(fraction.padEnd(6, '0'));
}

export function capacity(
  amount: number | null,
  rate: { paid: number; costMicros: number }
): number | null {
  if (
    amount === null ||
    !Number.isSafeInteger(amount) ||
    amount < 0 ||
    !Number.isSafeInteger(rate.costMicros) ||
    !Number.isSafeInteger(rate.paid) ||
    rate.costMicros <= 0 ||
    rate.paid <= 0
  )
    return null;
  return Number((BigInt(amount) * BigInt(rate.paid)) / BigInt(rate.costMicros));
}
