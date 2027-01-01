import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import OrderRecord from './OrderRecord';
import { RecordList } from './RecordList';
import { matchesOrder, type OrderSummary } from '../utils/orderStages';

vi.mock('../context/TranslateContext', () => ({
  useTranslate: () => ({ uiT: (en: string) => en }),
}));

const order: OrderSummary = {
  _id: 'order-12345678',
  customerId: { _id: 'c1', name: 'Asha Singh', mobile: '+91 90000 00001' },
  status: 'In Lab',
  quantity: 3,
  forwardedCount: 1,
  createdAt: '2024-01-01',
  deliveryDate: '2024-01-02',
  frameBrand: 'Knight Horse',
  frameModel: 'KH24',
  lensBrand: 'Optics',
  lensType: 'Progressive',
  billInfo: { totalAmount: 4000, pendingAmount: 1250.5, billNumber: 'INV-14' },
  prescription: {
    pd: '62',
    rightEye: { dv: { sph: 0, cyl: -1, axis: 90, va: '6/6' }, nv: { sph: 1 } },
    leftEye: { dv: { sph: -1.25 }, nv: {} },
  },
};

function render(patch: Partial<OrderSummary> = {}, showProgress = false) {
  return renderToStaticMarkup(
    createElement(OrderRecord, {
      order: { ...order, ...patch },
      showProgress,
      onOpen: () => {},
      children: 'Action',
    })
  );
}

it('matches and displays the same identity, reference, invoice and products in pickup and delivery', () => {
  const html = render();
  for (const text of [
    'Asha Singh',
    'ORD-12345678',
    'INV-14',
    'Knight Horse',
    'KH24',
    'Progressive',
  ]) {
    expect(html).toContain(text);
    expect(matchesOrder(order, text.toLowerCase())).toBe(true);
  }
  expect(matchesOrder(order, 'knight horse kh24')).toBe(true);
  expect(matchesOrder(order, 'unrelated')).toBe(false);
  expect(html).toContain('href="tel:+919000000001"');
  expect(html).not.toContain('Right (OD)');
});

it('keeps progress and short Rx without extra text in order processing', () => {
  const html = render({ notes: 'Case requested' }, true);
  expect(html).toContain('aria-current="step"');
  expect(html).toContain('1 / 3 → Ready');
  expect(html).toContain('aria-label="Right eye"');
  expect(html).toContain('aria-label="Left eye"');
  expect(html).not.toMatch(/>O[DS]</);
  expect(html).not.toContain('<thead');
  expect(html).toMatch(/>0\.00<.*>-1\.00<.*>×<.*>90°</);
  expect(html).not.toContain('6/6');
  expect(html).not.toContain('Case requested');
  expect(html).not.toContain('Notes &amp; extras');
  expect(html).not.toContain('INV-14');
  expect(html).not.toContain('record-balance');
  expect(html).not.toContain('>ORD-12345678<');
  expect(html).not.toContain('× 3<');
});

it('distinguishes an unpaid balance from a paid order or a missing bill', () => {
  expect(render()).toContain('₹1,250.50 due');
  expect(render({ billInfo: { totalAmount: 4000, pendingAmount: 0 } })).toContain('Paid');
  const unbilled = render({ billInfo: undefined });
  expect(unbilled).toContain('No linked bill');
  expect(unbilled).not.toContain('Paid');
});

it('never flags delivered or cancelled orders as overdue', () => {
  expect(render()).toContain('Overdue');
  expect(render({ deliveryDate: '2099-01-01' }, true)).toMatch(/<time[^>]*text-red-700/);
  expect(render({ status: 'Delivered', actualDeliveryDate: '2024-01-05' }, true)).not.toMatch(
    /<time[^>]*text-red-700/
  );
  const delivered = render({ status: 'Delivered', actualDeliveryDate: '2024-01-05' });
  expect(delivered).toContain('dateTime="2024-01-05"');
  expect(delivered).not.toContain('Overdue');
  expect(render({ status: 'Cancelled' }, true)).not.toContain('Overdue');
});

it('separates frame and lens details and expands the layer count', () => {
  const html = render({ lensType: 'Progressive · Both eyes · 2L' });
  expect(html).not.toContain('Both eyes');
  expect(html).toMatch(
    /lucide-glasses.*Frame.*Knight Horse KH24.*lucide-layers.*Lens.*Optics Progressive.*2 layers/
  );
});

it('shows a half pair with the lens icon only', () => {
  const html = render({
    frameBrand: undefined,
    frameModel: undefined,
    lensType: 'Near · Left OS · half pair',
  });
  expect(html).not.toContain('lucide-glasses');
  expect(html).toContain('lucide-layers');
  expect(html).toContain('Left OS · half pair');
});

it('keeps a left-only reading on the left-eye side and preserves zero and missing values', () => {
  const html = render(
    {
      prescription: {
        rightEye: { dv: {}, nv: {} },
        leftEye: { dv: { cyl: -2, axis: 0 }, nv: { sph: 0 } },
      },
    },
    true
  );
  expect(html).not.toContain('data-eye="R"');
  expect(html.match(/data-eye="L"/g)).toHaveLength(2);
  expect(html).toMatch(/>—<.*>-2\.00<.*>0°<.*>NV<.*>0\.00</);
});

it('shows the amount to collect and a red due date on compact delivery cards', () => {
  const html = renderToStaticMarkup(
    createElement(OrderRecord, {
      order: { ...order, status: 'Ready', quantity: 1, deliveryDate: '2099-04-01' },
      delivery: true,
      onOpen: () => {},
      children: 'Deliver & collect',
    })
  );
  expect(html).toContain('₹1,250.50 due');
  expect(html).not.toContain('record-state');
  expect(html.indexOf('<time')).toBeLessThan(html.indexOf('record-items'));
  expect(html).toMatch(/<time[^>]*text-red-700/);
  expect(html).not.toContain('INV-14');
  expect(html).not.toContain('>ORD-12345678<');
  expect(html).not.toContain('× 1<');
});

it('keeps the pickup headings aligned with its four card columns', () => {
  const html = renderToStaticMarkup(createElement(RecordList, { mode: 'pickup', children: null }));
  expect(
    html
      .match(/<span>[^<]+<\/span>|<span class="text-right">[^<]+<\/span>/g)
      ?.map((tag) => tag.replace(/<[^>]+>/g, ''))
  ).toEqual(['Customer', 'Items', 'Balance', 'Actions']);
});
