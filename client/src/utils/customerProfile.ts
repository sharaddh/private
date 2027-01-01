import type { Bill } from '../types';

export { serializeEye as eyeForSave } from './nearVision';
export function billSummary<T extends Pick<Bill, 'status' | 'pendingAmount' | 'totalAmount'>>(
  bills: T[]
) {
  let due = 0,
    billed = 0;
  const unpaid: T[] = [],
    paid: T[] = [],
    cancelled: T[] = [];
  for (const bill of bills) {
    if (bill.status === 'Cancelled') {
      cancelled.push(bill);
      continue;
    }
    billed += bill.totalAmount || 0;
    due += bill.pendingAmount || 0;
    if (bill.pendingAmount > 0) unpaid.push(bill);
    else paid.push(bill);
  }
  return { due, billed, priority: [...unpaid, ...paid, ...cancelled] };
}

type LinkedRecord = { _id: string; status?: string; orderId?: unknown; visitId?: unknown };
export function recordId(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const obj = value as { _id?: string; id?: string };
  return obj._id || obj.id || '';
}
export function byVisitId<T extends LinkedRecord>(rows: T[]) {
  const map = new Map<string, T[]>();
  for (const row of rows) {
    const id = recordId(row.visitId);
    if (!id) continue;
    if (!map.has(id)) map.set(id, []);
    map.get(id)!.push(row);
  }
  return map;
}
export function visitRecords<O extends LinkedRecord, B extends LinkedRecord>(
  orders: O[],
  bills: B[],
  focus = ''
) {
  const active = <T extends LinkedRecord>(rows: T[]) =>
    rows.find((r) => r.status !== 'Cancelled') || rows[0];
  const picked = bills.find((b) => b._id === focus);
  const orderId = recordId(picked?.orderId);
  const order = orderId
    ? orders.find((o) => o._id === orderId)
    : orders.find((o) => o._id === focus) || active(orders);
  const matching = order ? bills.filter((b) => recordId(b.orderId) === order._id) : [];
  const bill =
    picked ||
    active(matching) ||
    (!order
      ? active(bills)
      : orders.length === 1
        ? active(bills.filter((b) => !b.orderId))
        : undefined);
  return { order, bill };
}
export function visitLabel(type: string, t: (en: string, hi: string) => string) {
  const labels: Record<string, string> = {
    new: t('New glasses', 'नया चश्मा'),
    frame_change: t('Frame change', 'फ्रेम बदलें'),
    new_lens: t('New lenses', 'नए लेंस'),
    contact_lens: t('Contact lenses', 'कॉन्टैक्ट लेंस'),
    service: t('Service', 'सेवा'),
    direct_sell: t('Direct sale', 'सीधी बिक्री'),
    other: t('Other', 'अन्य'),
  };
  return labels[type] || type?.replace(/_/g, ' ') || t('Visit', 'विज़िट');
}
