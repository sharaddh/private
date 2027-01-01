import { expect, it } from 'vitest';
import { filterPayments, paymentRow } from './paymentList';
import type { Payment } from '../types';
const payment: Payment = {
  _id: 'p',
  customerId: 'c',
  customer: { name: 'Asha Patel', mobile: '9000000000' },
  bill: { billNumber: 'INV-42' },
  amount: 120.15,
  paymentMode: 'Cash',
  paymentDate: '2026-12-31T18:30:00.000Z',
  createdAt: '2027-01-02T12:00:00Z',
};
const rows = [
  paymentRow(payment),
  paymentRow({ ...payment, _id: 'p2', amount: 30.1, paymentMode: 'नकद' }),
  paymentRow({
    ...payment,
    _id: 'p3',
    bill: null,
    amount: 500,
    paymentMode: 'UPI',
    notes: 'Deposit',
  }),
];
it('counts each split tender once and combines translated method names', () => {
  const result = filterPayments(rows, '+91 90000 00000', 'Cash', 'lowest');
  expect(result.total).toBe(150.25);
  expect(result.matches.map((r) => r.payment._id)).toEqual(['p2', 'p']);
  expect(result.totals.get('UPI')).toBe(500);
  expect(result.totals.get('Cash')).toBe(150.25);
});
it('uses only matching receipts for search totals and keeps backdated receipts date-only', () => {
  expect(filterPayments(rows, 'inv-42', '', 'newest').total).toBe(150.25);
  expect(filterPayments(rows, 'Deposit', '', 'newest').total).toBe(500);
  expect(filterPayments(rows, 'Deposit', 'Card', 'newest').total).toBe(0);
  expect(rows[0].date).not.toContain(':');
});
