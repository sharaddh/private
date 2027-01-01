import type { Payment } from '../types';
import { formatCollectionTime } from './date';
import { visitCurrency, money } from './visit';

const aliases: Record<string, string> = {
  नकद: 'Cash',
  कार्ड: 'Card',
  बैंक: 'Bank Transfer',
  बीमा: 'Insurance',
};
export function paymentRow(p: Payment) {
  const customer = typeof p.customerId === 'object' ? p.customerId : null;
  const name = p.customer?.name || customer?.name || '—';
  const mobile = p.customer?.mobile || customer?.mobile || '';
  const customerId = customer?._id || (typeof p.customerId === 'string' ? p.customerId : '');
  const mode = aliases[p.paymentMode] || p.paymentMode || 'Cash';
  const date = formatCollectionTime(p.paymentDate);
  const bill = p.bill?.billNumber;
  const search = [
    name,
    mobile,
    bill,
    mode,
    p.paymentMode,
    p.notes,
    p.amount,
    visitCurrency(p.amount),
    date,
  ]
    .join(' ')
    .toLowerCase();
  return { payment: p, customerId, name, mobile, bill, mode, date, search };
}
export type PaymentRow = ReturnType<typeof paymentRow>;
export type PaymentSort =
  | 'newest'
  | 'oldest'
  | 'highest'
  | 'lowest'
  | 'customer'
  | 'mode'
  | 'notes'
  | 'customerDesc'
  | 'modeDesc'
  | 'notesDesc';
export function filterPayments(rows: PaymentRow[], query: string, mode: string, sort: PaymentSort) {
  const term = query.trim().toLowerCase();
  const digits = /^[+\d() -]+$/.test(term)
    ? term.replace(/\D/g, '').replace(/^91(?=\d{10}$)/, '')
    : '';
  const totals = new Map<string, number>();
  const matches: PaymentRow[] = [];
  let total = 0;
  for (const row of rows) {
    if (
      term &&
      !row.search.includes(term) &&
      !(digits && row.mobile.replace(/\D/g, '').includes(digits))
    )
      continue;
    const amount = money(row.payment.amount);
    totals.set(row.mode, money((totals.get(row.mode) ?? 0) + amount));
    if (mode && row.mode !== mode) continue;
    matches.push(row);
    total = money(total + amount);
  }
  // API returns newest first, with a stable tie-breaker across pages.
  const direction = sort.endsWith('Desc') ? -1 : 1;
  if (sort === 'oldest') matches.reverse();
  else if (sort !== 'newest')
    matches.sort((a, b) => {
      if (sort.startsWith('customer')) return direction * a.name.localeCompare(b.name);
      if (sort.startsWith('mode')) return direction * a.mode.localeCompare(b.mode);
      if (sort.startsWith('notes'))
        return direction * (a.payment.notes || '').localeCompare(b.payment.notes || '');
      return (sort === 'highest' ? -1 : 1) * (a.payment.amount - b.payment.amount);
    });
  return { matches, total, totals };
}
