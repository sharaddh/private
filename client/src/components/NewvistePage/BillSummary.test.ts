import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import BillSummary from './BillSummary';
import { priceVisit, type Offer } from '../../utils/visit';
import { visitCart, type CartLine } from '../../utils/visitCart';
import type { SplitRow } from '../../utils/splitAllocation';

vi.mock('../../context/TranslateContext', () => ({
  useTranslate: () => ({ uiT: (english: string) => english }),
}));

function summary(items: CartLine[], overall: Offer, payments: SplitRow[] = [], scheme = 0) {
  const pricing = priceVisit(items, overall, scheme);
  return renderToStaticMarkup(createElement(BillSummary, { pricing, items, payments }))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
const items = visitCart(
  [
    {
      sku: '',
      brand: 'City',
      model: 'AB52',
      color: 'Black',
      qty: 2,
      price: 1150,
      offer: { mode: 'percent', value: 10 },
    },
  ],
  [
    {
      sku: '',
      brand: 'Clear',
      index: '1.61',
      features: [],
      coating: 'AR',
      price: 2800,
      offer: { mode: 'amount', value: 200 },
    },
  ],
  [],
  []
);
it('names each discounted product, then shows the overall discount and total before payments', () => {
  const text = summary(items, { mode: 'percent', value: 10 }, [{ mode: 'Cash', amount: 500 }]);
  expect(text).toContain('Subtotal ₹5,100 Item discounts ₹430');
  expect(text).toContain('Frame · City AB52 (Black) · 10% ₹230');
  expect(text).toContain('Lens · Clear · Flat ₹200');
  expect(text).toContain('Overall discount 10% of ₹4,670 ₹467 Total discount −₹897');
  expect(text).toContain('Final total ₹4,203 Paid · Cash −₹500 Balance due ₹3,703');
});
it('counts scheme savings once and keeps split tenders out of discounts', () => {
  const text = summary(
    items,
    { mode: 'amount', value: 120 },
    [
      { mode: 'Cash', amount: 500 },
      { mode: 'UPI', amount: 1500 },
    ],
    2550
  );
  expect(text).toContain('Ayushman ₹2,550 Overall discount · Flat ₹120 Total discount −₹3,100');
  expect(text).toContain('Final total ₹2,000 Paid · Cash −₹500 Paid · UPI −₹1,500 Fully paid ₹0');
});
it('reports fractional savings, omits undiscounted products and flags excess payment', () => {
  const sale = visitCart(
    [],
    [],
    [{ name: 'Case', price: 100 }],
    [{ description: 'Care kit', price: 350, qty: 3, offer: { mode: 'percent', value: 5 } }]
  );
  const text = summary(sale, { mode: 'amount', value: 97.5 }, [{ mode: 'Cash', amount: 1100 }]);
  expect(text).not.toContain('Case');
  expect(text).toContain('Care kit · 5% ₹52.50');
  expect(text).toContain('Total discount −₹150 Final total ₹1,000');
  expect(text).toContain('Overpaid ₹100');
});
it('shows a zero discount and a fully waived bill without inventing a payment', () => {
  const sale = visitCart([], [], [{ name: 'Case', price: 200 }], []);
  expect(summary(sale, { mode: 'amount', value: 0 })).toContain(
    'Total discount ₹0 Final total ₹200 Paid ₹0 Balance due ₹200'
  );
  expect(summary(sale, { mode: 'percent', value: 100 })).toContain(
    'Total discount −₹200 Final total ₹0 Paid ₹0 Nothing due ₹0'
  );
});
