import { expect, it } from 'vitest';
import { previewDiscount } from './pickupDiscount';

it('previews pickup savings on the unpaid amount', () => {
  expect(previewDiscount(1200, { mode: 'percent', text: '12.5' })).toMatchObject({
    saved: 150,
    total: 1050,
    error: null,
  });
  expect(previewDiscount(650, { mode: 'amount', text: '50.50' })).toMatchObject({
    saved: 50.5,
    total: 599.5,
  });
  expect(previewDiscount(650, { mode: 'percent', text: '100' }).total).toBe(0);
});
it('keeps invalid discounts out of totals', () => {
  for (const text of ['-1', '0', '101', '1.234', '1e2', 'abc']) {
    const preview = previewDiscount(1200, { mode: 'percent', text });
    expect(preview.error).toBeTruthy();
    expect(preview.total).toBe(1200);
  }
  expect(previewDiscount(650, { mode: 'amount', text: '650.01' }).error).toBe('limit');
  expect(previewDiscount(650, { mode: 'amount', text: '' }).error).toBeNull();
});
