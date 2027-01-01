import { expect, it } from 'vitest';
import {
  pdTotal,
  priceVisit,
  suggestName,
  optionsFor,
  lensForVisit,
  layerCount,
  lensLabel,
  displayBillItem,
} from './visit';
it('calculates PD only after both eyes are entered', () => {
  expect(pdTotal('31.5', '32')).toBe('63.5');
  expect(pdTotal('31.5', '')).toBe('');
});
it('suggests names and retains previous words', () => {
  expect(suggestName('Asha Shrma', [])).toContain('Asha Sharma');
  expect(suggestName('Shara', ['Sharad Tiwari'])).toContain('Sharad');
});
it('deduplicates saved frame options', () => {
  const frame = { brand: 'KMJ', model: 'A21', color: '' };
  expect(optionsFor([frame, frame], [], [])).toHaveLength(2);
});
it('previews item discounts before the visit discount', () => {
  expect(
    priceVisit(
      [
        { description: 'Frame', qty: 2, price: 500, offer: { mode: 'percent', value: 10 } },
        { description: 'Lens', qty: 1, price: 2000, offer: { mode: 'amount', value: 200 } },
      ],
      { mode: 'percent', value: 10 }
    )
  ).toMatchObject({ lines: 300, visit: 270, total: 2430, invalid: false });
  expect(priceVisit([], { mode: 'amount', value: 1 }).invalid).toBe(true);
});
const sampleLens = {
  sku: '',
  brand: 'KMJ',
  design: 'Progressive',
  eye: 'Right' as const,
  features: [],
  index: '',
  coating: 'AR',
  layers: '10L',
  expiry: '2027-10-15',
};
it('uses both eyes for glasses and keeps the half pair only for a standalone lens', () => {
  expect(lensForVisit(sampleLens, 'new')).toMatchObject({
    eye: 'Both',
    layers: '10L',
    expiry: undefined,
  });
  expect(lensForVisit(sampleLens, 'new_lens').eye).toBe('Right');
  expect(lensForVisit(sampleLens, 'contact_lens')).toMatchObject({
    eye: 'Right',
    coating: '',
    layers: undefined,
    expiry: sampleLens.expiry,
  });
});
it('omits the default pair from lens details and preserves half pairs', () => {
  expect(lensLabel({ ...sampleLens, eye: 'Both' })).toBe('Progressive · 10L');
  expect(lensLabel(sampleLens)).toContain('Right OD · half pair');
  expect(displayBillItem('Lens: KMJ · Progressive · Both eyes · 10L')).toBe(
    'Lens: KMJ · Progressive · 10L'
  );
  expect(displayBillItem('Lens: KMJ · Left OS · half pair')).toBe(
    'Lens: KMJ · Left OS · half pair'
  );
});
it.each(['Hardcoat', 'Hard coat', ' HARD-COAT '])(
  'excludes stale layer counts with %s',
  (coating) => {
    const item = { ...sampleLens, coating };
    expect(lensForVisit(item, 'new').layers).toBeUndefined();
    expect(lensLabel(item)).not.toContain('10L');
    expect(optionsFor([], [item], []).map((o) => o.field)).not.toContain('lensLayers');
  }
);
it('normalizes repeated layer counts, designs and brand spelling', () => {
  for (const label of ['10', '10 layers', '10L coating', '10l'])
    expect(layerCount(label)).toBe('10L');
  for (const label of ['0', '-1', '2.5', 'abc']) expect(layerCount(label)).toBe('');
  const suggestions = optionsFor(
    [],
    [sampleLens, { ...sampleLens, brand: ' kmj ', layers: '10 layers' }],
    []
  );
  expect(suggestions.filter((s) => s.field === 'lensBrand')).toHaveLength(1);
  expect(suggestions.filter((s) => s.field === 'lensLayers')).toEqual([
    { field: 'lensLayers', value: '10L' },
  ]);
  expect(suggestions).toContainEqual({ field: 'lensDesigns', value: 'Progressive' });
});

it('keeps per-row net prices and the visit discount in sync when quantity changes', () => {
  const bill = priceVisit(
    [
      { description: 'Frame', price: 1150, qty: 2, offer: { mode: 'percent', value: 10 } },
      { description: 'Lens', price: 2800, qty: 1, offer: { mode: 'amount', value: 200 } },
    ],
    { mode: 'percent', value: 10 }
  );
  expect(bill.rows.map((row) => row.total)).toEqual([2070, 2600]);
  expect(bill).toMatchObject({
    subtotal: 5100,
    lines: 430,
    afterItems: 4670,
    visit: 467,
    total: 4203,
    invalid: false,
  });
});
it('deducts a flat discount once per row and rounds a percentage per row before summing', () => {
  const frame = { description: 'Frame', price: 100.05, qty: 2 };
  const result = priceVisit(
    [
      { ...frame, offer: { mode: 'amount', value: 5 } },
      { ...frame, offer: { mode: 'percent', value: 12.5 } },
    ],
    { mode: 'amount', value: 10 },
    50
  );
  expect(result.rows.map((r) => r.discount)).toEqual([5, 25.01]);
  expect(result).toMatchObject({
    subtotal: 400.2,
    afterItems: 370.19,
    base: 320.19,
    total: 310.19,
    invalid: false,
  });
});
it('catches bad prices, quantities and discount limits even when a row is free', () => {
  const frame = { description: 'Frame', price: 100, qty: 1 };
  const overall = { mode: 'amount' as const, value: 0 };
  for (const invalid of [
    { price: -1 },
    { qty: 0 },
    { qty: 1.25 },
    { price: Infinity },
    { qty: NaN },
    { offer: { mode: 'amount' as const, value: 100.001 } },
    { price: 0, offer: { mode: 'percent' as const, value: -5 } },
    { offer: { mode: 'percent' as const, value: 101 } },
  ]) {
    const result = priceVisit([{ ...frame, ...invalid }], overall);
    expect(result.invalid).toBe(true);
    expect(result.rows[0].invalid).toBe(true);
  }
  expect(priceVisit([frame], { mode: 'percent', value: 100 })).toMatchObject({
    total: 0,
    invalid: false,
  });
  expect(priceVisit([frame], { mode: 'amount', value: 100.001 }).invalid).toBe(true);
});
