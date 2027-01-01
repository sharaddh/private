import { shopDay, daysBetween } from '../utils/date';
import api from '../api';
import { buildQueryString } from './base';
import type { Bill, Customer, InventoryItem } from '../types';

export type ReportTab = 'sales' | 'customers' | 'pending' | 'inventory';
export type Range = { start: string; end: string };
export const pageSize = 50;
export function reportRange(index: number, now = new Date()): Range {
  if (index < 0 || index === 5) return { start: '', end: '' };
  if (index === 6) return { start: shopDay(-1, now), end: shopDay(-1, now) };
  const day = new Date(now.getTime() + 330 * 60000);
  const end = day.toISOString().slice(0, 10);
  if (index === 1) day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  if (index >= 2) day.setUTCDate(1);
  if (index === 3) day.setUTCMonth(Math.floor(day.getUTCMonth() / 3) * 3);
  if (index === 4) day.setUTCMonth(0);
  return { start: day.toISOString().slice(0, 10), end };
}

export interface Sales {
  methods?: { mode: string; count: number; amount: number }[];
  totalRevenue: number;
  totalCollection: number;
  outstanding: number;
  billCount: number;
  paymentCount: number;
  totalDiscount: number;
}
interface Inventory {
  overview: {
    totalQuantity: number;
    totalItems: number;
    totalValue: number;
    lowStockCount: number;
  };
  lowStockItems: InventoryItem[];
  categoryBreakdown: { _id: string; count: number; totalQuantity: number }[];
}
interface Rows<T> {
  rows: T[];
  total: number;
}
export interface ReportData {
  sales?: Sales;
  inventory?: Inventory;
  customers?: Rows<Customer> & { topCustomers: Customer[]; firstVisit: number; returning: number };
  pending?: Rows<Bill> & { amount: number; overdue: number };
}
async function read<T>(path: string) {
  const res = await api.get<T>('/api/reports/' + path);
  if (!res.success || !res.data) throw new Error('Report unavailable');
  return res.data;
}
export async function loadReport(
  tab: ReportTab,
  range: Range,
  page: number,
  limit = pageSize,
  search = ''
): Promise<ReportData> {
  const dates = { startDate: range.start, endDate: range.end };
  if (tab === 'sales') return { sales: await read('revenue' + buildQueryString(dates)) };
  if (tab === 'inventory') return { inventory: await read('inventory') };
  const query = buildQueryString({ page, limit, search, ...(tab === 'pending' ? dates : {}) });
  if (tab === 'customers') return { customers: await read('rows/customers' + query) };
  return { pending: await read('rows/pending' + query) };
}

// Never download an incomplete file if results changed while paging.
export async function exportRows<K extends 'customers' | 'pending'>(
  tab: K,
  range: Range,
  total: number,
  search = ''
) {
  const rows: (Customer | Bill)[] = [];
  const branch = localStorage.getItem('currentBranchId');
  for (let page = 1; rows.length < total; page++) {
    const part = (await loadReport(tab, range, page, 200, search))[tab];
    if (
      !part?.rows.length ||
      part.total !== total ||
      branch !== localStorage.getItem('currentBranchId')
    )
      throw new Error('Report changed');
    rows.push(...part.rows);
  }
  if (rows.length !== total || new Set(rows.map((row) => row._id)).size !== total)
    throw new Error('Report changed');
  return rows as (K extends 'customers' ? Customer : Bill)[];
}

export function csvCell(value: string | number) {
  if (typeof value === 'number') return String(value);
  const text = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + text.replace(/"/g, '""') + '"';
}

export function billAge(createdAt: string, today = shopDay()) {
  return Math.max(0, daysBetween(shopDay(0, new Date(createdAt)), today));
}
export function billProgress(sales: Sales) {
  const paid = Math.max(0, sales.totalRevenue - sales.outstanding);
  return {
    paid,
    percent: sales.totalRevenue > 0 ? Math.min(100, (paid / sales.totalRevenue) * 100) : null,
  };
}
