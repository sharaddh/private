import api from '../api';
import { buildQueryString } from './base';
import type { PaginatedResponse } from '../types';

type Filters =
  | { customerId: string }
  | {
      status: string;
      view?: 'delivery';
      customerId?: string;
      dateField?: string;
      startDate?: string;
      endDate?: string;
    }
  | { startDate: string; endDate: string };

// For scoped screens with client-side totals or search. Large directories use
// server pagination instead. Never display a partial list as a complete result.
export async function readScopedRows<T extends { _id: string }>(
  path: string,
  filters: Filters,
  signal?: AbortSignal
): Promise<T[]> {
  const branch = localStorage.getItem('currentBranchId');
  const rows: T[] = [];
  const seen = new Set<string>();
  const limit = 200;
  let total: number | undefined;
  for (let page = 1; ; page++) {
    const res = await api.get<PaginatedResponse<T> | T[]>(
      path + buildQueryString({ ...filters, page, limit })
    );
    if (
      signal?.aborted ||
      !res.success ||
      !res.data ||
      branch !== localStorage.getItem('currentBranchId')
    )
      throw new Error('List unavailable');
    const data = res.data;
    const batch = Array.isArray(data) ? data : data.data;
    if (!Array.isArray(batch)) throw new Error('Invalid list');
    for (const item of batch) {
      if (!item._id || seen.has(item._id)) throw new Error('List changed');
      seen.add(item._id);
      rows.push(item);
    }
    if (Array.isArray(data)) {
      if (batch.length < limit) return rows;
    } else {
      total ??= data.total;
      if (
        data.total !== total ||
        data.page !== page ||
        (!batch.length && data.hasMore) ||
        (!data.hasMore && rows.length !== total)
      )
        throw new Error('List changed');
      if (!data.hasMore) return rows;
    }
  }
}
