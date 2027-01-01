import { useEffect, useMemo, useState } from 'react';
import { orderService } from '../services';
import type { Order } from '../types';
import { shopDay } from '../utils/date';

export type PickupPeriod = 'all' | 'today' | 'late' | 'upcoming';

export function usePickupOrders(input: string, enabled: boolean) {
  const [period, setPeriod] = useState<PickupPeriod>('all');
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const today = shopDay();
  const search = input.trim();
  useEffect(() => {
    const timer = setTimeout(
      () => {
        setQuery(search);
        setPage(1);
      },
      search ? 250 : 0
    );
    return () => clearTimeout(timer);
  }, [search]);
  const request = useMemo(
    () =>
      enabled
        ? {
            query,
            page,
            attempt,
            startDate: period === 'today' ? today : period === 'upcoming' ? shopDay(1) : undefined,
            endDate: period === 'today' ? today : period === 'late' ? shopDay(-1) : undefined,
          }
        : null,
    [enabled, query, page, attempt, period, today]
  );
  const [result, setResult] = useState<{
    request: typeof request;
    rows: Order[];
    pages: number;
    total: number;
    failed: boolean;
  }>({ request: null, rows: [], pages: 1, total: 0, failed: false });
  useEffect(() => {
    if (!request) return;
    let active = true;
    orderService
      .listFiltered({
        view: 'delivery',
        status: 'Ready',
        search: request.query,
        dateField: 'deliveryDate',
        page: request.page,
        limit: 25,
        startDate: request.startDate,
        endDate: request.endDate,
      })
      .then((res) => {
        if (!active) return;
        if (!res.success || !res.data || !Array.isArray(res.data.data)) throw new Error();
        const pages = Math.max(1, res.data.pages);
        if (request.page > pages) {
          setPage(pages);
          return;
        }
        setResult({ request, failed: false, rows: res.data.data, total: res.data.total, pages });
      })
      .catch(() => {
        if (active) setResult({ request, failed: true, rows: [], pages: 1, total: 0 });
      });
    return () => {
      active = false;
    };
  }, [request]);
  return {
    rows: result.rows,
    pages: result.pages,
    total: result.total,
    loading: result.request !== request || query !== search,
    failed: result.failed,
    page,
    setPage,
    period,
    filter: (value: PickupPeriod) => {
      setPeriod(value);
      setPage(1);
    },
    refresh: () => setAttempt((v) => v + 1),
  };
}
