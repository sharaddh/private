import { expect, it } from 'vitest';
import { parseMoney, capacity, remaining, snapshot, type BillingUsage } from './whatsappBilling';

const usage: BillingUsage = {
  branchId: 'branch',
  priced: 6,
  accountKey: 'sample',
  currency: 'INR',
  asOf: 3000000,
  start: 408000,
  volume: 6,
  costMicros: 690000,
  india: { utility: { paid: 6, costMicros: 690000 }, marketing: { paid: 0, costMicros: 0 } },
  days: [
    { end: 500000, costMicros: 345000 },
    { end: 3010000, costMicros: 345000 },
  ],
};

it('counts only whole messages, preserving sub-paisa rates', () => {
  expect(capacity(parseMoney('100'), usage.india.utility)).toBe(869);
  expect(capacity(parseMoney('0.69'), usage.india.utility)).toBe(6);
  expect(capacity(parseMoney('0.11'), usage.india.utility)).toBe(0);
  expect(capacity(parseMoney('100'), usage.india.marketing)).toBeNull();
  expect(parseMoney('0.115', 6)).toBe(115000);
  for (const invalid of ['', '-1', '0.001', '1e6', 'NaN', 'Infinity'])
    expect(parseMoney(invalid)).toBeNull();
});
it('subtracts only new charges, even if old report days expire', () => {
  const saved = snapshot(usage, 1000000);
  expect(remaining(usage, saved)).toBe(1000000);
  const next = {
    ...usage,
    start: 510000,
    asOf: 3102000,
    days: [
      { end: 3010000, costMicros: 460000 },
      { end: 3100000, costMicros: 200000 },
    ],
  };
  expect(remaining(next, saved)).toBe(685000);
  expect(remaining(next, snapshot(usage, 100000))).toBe(0);
  expect(remaining({ ...next, start: 3000000 }, saved)).toBeNull();
  expect(remaining({ ...next, days: [] }, saved)).toBeNull();
  expect(remaining(next, { ...saved, asOf: 3200000 })).toBeNull();
});
