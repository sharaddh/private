import { expect, it } from 'vitest';
import { billSummary, eyeForSave, byVisitId, visitRecords } from './customerProfile';

it('retains zero powers, near vision, axis and previous correction when editing', () => {
  expect(
    eyeForSave({
      dv: { sph: '0', cyl: '-1.25', axis: '90', va: '6/6' },
      nv: { sph: '+2.25' },
      pc: { axis: 0 },
    })
  ).toEqual({
    dv: { sph: 0, cyl: -1.25, axis: 90, va: '6/6' },
    nv: { sph: 2.25 },
    pc: { axis: 0 },
  });
});
it('can clear an eye without substituting zero power', () => {
  expect(eyeForSave({ dv: { sph: ' ', cyl: null }, nv: {} })).toEqual({});
});
it('rejects malformed powers instead of submitting a null reading', () => {
  expect(() => eyeForSave({ dv: { sph: '-' } })).toThrow(/SPH/);
});
it('excludes cancellations from totals while preserving searchable history', () => {
  const paid = { status: 'Active', totalAmount: 800, pendingAmount: 0 } as const;
  const cancelled = { status: 'Cancelled', totalAmount: 500, pendingAmount: 500 } as const;
  const pending = { status: 'Active', totalAmount: 900, pendingAmount: 50 } as const;
  const bills = [cancelled, paid, pending];
  expect(billSummary(bills)).toEqual({
    billed: 1700,
    due: 50,
    priority: [pending, paid, cancelled],
  });
  expect(bills[0]).toBe(cancelled);
});
it('matches histories by visit and exact order, including a bill opened directly', () => {
  const a = { _id: 'a', visitId: 'v' },
    b = { _id: 'b', visitId: { _id: 'v' } };
  const orders = byVisitId([a, b, { _id: 'unrelated', visitId: 'w' }]).get('v')!;
  const first = { _id: '1', orderId: 'a', status: 'Active' },
    cancelled = { _id: '2', orderId: 'a', status: 'Cancelled' },
    second = { _id: '3', orderId: 'b' };
  expect(visitRecords(orders, [second, cancelled, first])).toEqual({ order: a, bill: first });
  expect(visitRecords(orders, [first, second], '3')).toEqual({ order: b, bill: second });
  expect(visitRecords(orders, [first], 'b').bill).toBeUndefined();
  expect(visitRecords(orders, [cancelled, first], '2')).toEqual({ order: a, bill: cancelled });
});
