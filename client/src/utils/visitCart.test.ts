import { expect, it } from 'vitest';
import { visitCart, repeatProducts, stockLines, type SavedOrder } from './visitCart';
import { priceVisit } from './visit';
const lens = {
  sku: 'z21',
  brand: 'KMJ',
  eye: 'Left',
  design: 'Progressive',
  index: '1.67',
  features: ['UV'],
  coating: 'AR',
  price: 1200,
  qty: 2,
  offer: { mode: 'percent', value: 10 },
} as const;
const frame = {
  sku: 'Z21',
  brand: 'A',
  color: 'Blue',
  model: 'Q',
  price: 340,
  quantity: 3,
  qty: 2,
};
it('keeps the discounts, quantities and original product indexes when the order changes', () => {
  const lines = visitCart(
    [frame],
    [{ ...lens, features: [...lens.features] }],
    [{ name: 'Case', price: 100 }],
    [{ description: 'Frame: repair', price: 40, qty: 1 }]
  );
  expect(lines.map((l) => [l.source, l.index])).toEqual([
    ['frame', 0],
    ['lens', 0],
    ['accessory', 0],
    ['manual', 0],
  ]);
  expect(lines[1].description).toContain('Left OS');
  expect(stockLines(lines)).toEqual([{ sku: 'Z21', quantity: 4, available: 3 }]);
  expect(priceVisit(lines, { mode: 'amount', value: 80 })).toMatchObject({
    lines: 240,
    total: 2900,
  });
  expect(visitCart([], [{ ...lens, features: [] }], [], [])[0]).toMatchObject({
    offer: lens.offer,
    qty: 2,
  });
});
const order: SavedOrder = {
  _id: 'o',
  customerId: 'c',
  createdAt: '2026-12-30',
  status: 'Delivered',
  accessories: ['Case'],
  accessoryDetails: [{ name: 'Case', price: 150, qty: 2 }],
};
it('requires fresh expiry dates and discounts for a repeated contact lens order', () => {
  const copy = repeatProducts({
    ...order,
    lensDetails: [{ ...lens, features: [], expiry: '2027-03-18' }],
  });
  expect(copy.type).toBe('contact_lens');
  expect(copy.lenses[0]).toMatchObject({ eye: 'Left', price: 1200, qty: 2 });
  expect(copy.lenses[0].expiry).toBeUndefined();
  expect(copy.lenses[0].offer).toBeUndefined();
  expect(copy.accessories[0]).toEqual(order.accessoryDetails![0]);
});
it('preserves frames and falls back to legacy lens details without copying stock availability', () => {
  const copy = repeatProducts({
    ...order,
    frameBrand: 'Blue',
    framePrice: 750,
    quantity: 2,
    extraFrames: [frame],
    lensBrand: 'Lens',
    lensPrice: 280,
    lensType: 'Bifocal',
  });
  expect(copy.frames.map((f) => [f.brand, f.qty, f.quantity])).toEqual([
    ['Blue', 2, undefined],
    ['A', 2, undefined],
  ]);
  expect(copy.lenses[0]).toMatchObject({ brand: 'Lens', price: 280, design: 'Bifocal', qty: 1 });
  expect(copy.type).toBe('new');
});

it('preserves a space while the cashier types a multi-word description', () => {
  expect(
    visitCart([], [], [], [{ description: 'Cleaning ', price: 50, qty: 1 }])[0].description
  ).toBe('Cleaning ');
});

it('keeps coating layers in repeated orders and in the customer bill only once', () => {
  const copy = repeatProducts({
    ...order,
    lensDetails: [{ ...lens, features: [], layers: '10L' }],
  });
  expect(copy.lenses[0].layers).toBe('10L');
  expect(visitCart([], copy.lenses, [], [])[0].description.match(/10L/g)).toHaveLength(1);
});
