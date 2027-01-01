import type { Order, OrderStatus } from '../types';
import { FileText, Package, Cog, CircleCheck, PackageCheck, Ban } from 'lucide-react';
export const icons = {
  Draft: FileText,
  Ordered: Package,
  'In Lab': Cog,
  Ready: CircleCheck,
  Delivered: PackageCheck,
  Cancelled: Ban,
};
export const colors = {
  Draft: 'bg-th-elevated text-th-secondary',
  Ordered: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  'In Lab': 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  Ready: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  Delivered: 'bg-th-elevated text-th-secondary',
  Cancelled: 'bg-red-500/10 text-red-700 dark:text-red-300',
};
export function reference(o: { _id: string }) {
  return 'ORD-' + o._id.replace(/-/g, '').slice(-8).toUpperCase();
}

export type OrderSummary = Order & {
  frame?: string;
  lens?: string;
  actualDeliveryDate?: string;
  billInfo?: NonNullable<Order['billInfo']> & { billNumber?: string };
};

export function frameSummary(o: OrderSummary) {
  return [o.frameBrand || o.frame, o.frameModel, o.frameColor, o.frameSize]
    .filter(Boolean)
    .join(' · ');
}
export function lensSummary(o: OrderSummary) {
  return [o.lensBrand || o.lens, o.lensType, o.lensMaterial, o.lensIndex, o.coating, o.tint]
    .filter(Boolean)
    .join(' · ');
}
export function stageLabels(uiT: (en: string, hi: string) => string) {
  return {
    Draft: uiT('Draft', 'ड्राफ्ट'),
    Ordered: uiT('Ordered', 'ऑर्डर किया'),
    'In Lab': uiT('In Lab', 'लैब में'),
    Ready: uiT('Ready', 'तैयार'),
    Delivered: uiT('Delivered', 'डिलीवर'),
    Cancelled: uiT('Cancelled', 'रद्द'),
  };
}
export const STATUS_STEPS: readonly OrderStatus[] = [
  'Draft',
  'Ordered',
  'In Lab',
  'Ready',
  'Delivered',
];

export function orderContact(o: Order) {
  const linked = typeof o.customerId === 'object' ? o.customerId : undefined;
  return { name: o.customer?.name || linked?.name, mobile: o.customer?.mobile || linked?.mobile };
}

export function matchesOrder(o: OrderSummary, query: string) {
  if (!query) return true;
  const { name, mobile } = orderContact(o);
  return [name, mobile, reference(o), o.billInfo?.billNumber, frameSummary(o), lensSummary(o)].some(
    (value) => value?.toLowerCase().replace(/ · /g, ' ').includes(query.replace(/ · /g, ' '))
  );
}
