import { expect, it, vi } from 'vitest';
import { billAge, billProgress, csvCell, reportRange } from './report.service';
import { readScopedRows } from './pages';
import api from '../api';
vi.mock('../api', () => ({ default: { get: vi.fn() } }));
it('calculates calendar presets in IST across week, quarter and year boundaries', () => {
  const now = new Date('2025-12-31T18:30:00Z');
  expect(reportRange(0, now)).toEqual({ start: '2026-01-01', end: '2026-01-01' });
  expect(reportRange(1, now).start).toBe('2025-12-29');
  expect(reportRange(3, new Date('2026-05-31T17:00:00Z')).start).toBe('2026-04-01');
  expect(reportRange(4, now).start).toBe('2026-01-01');
  expect(reportRange(5, now)).toEqual({ start: '', end: '' });
});
it('quotes commas, quotes and spreadsheet formulas', () => {
  expect(csvCell('a,"b"')).toBe('"a,""b"""');
  expect(csvCell('=1+1')).toBe('"\'=1+1"');
  expect(csvCell(-1)).toBe('-1');
});
it('follows scoped pages and rejects duplicates instead of counting them twice', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'test-branch' });
  try {
    const page = (n: number, id: string) => ({
      success: true,
      data: { page: n, total: 2, hasMore: n === 1, data: [{ _id: id }] },
    });
    const mock = vi.mocked(api.get);
    mock.mockResolvedValueOnce(page(1, '1')).mockResolvedValueOnce(page(2, '2'));
    const read = () => readScopedRows('/api/orders', { customerId: 'a' });
    expect(await read()).toEqual([{ _id: '1' }, { _id: '2' }]);
    mock.mockResolvedValueOnce(page(1, '1')).mockResolvedValueOnce(page(2, '1'));
    await expect(read()).rejects.toThrow('changed');
  } finally {
    vi.unstubAllGlobals();
  }
});
it('uses the shop calendar for yesterday and pending ages at midnight', () => {
  expect(reportRange(6, new Date('2026-12-31T18:30:00Z'))).toEqual({
    start: '2026-12-31',
    end: '2026-12-31',
  });
  expect(billAge('2026-12-01T18:29:59Z', '2027-01-01')).toBe(31);
  expect(billAge('2026-12-01T18:30:00Z', '2027-01-01')).toBe(30);
});
it('separates receipts from the paid share of bills issued in the selected period', () => {
  const sales = {
    totalRevenue: 1000,
    totalCollection: 1600,
    outstanding: 250,
    paymentCount: 2,
    billCount: 1,
    totalDiscount: 100,
  };
  expect(billProgress(sales)).toEqual({ paid: 750, percent: 75 });
  expect(billProgress({ ...sales, totalRevenue: 0, outstanding: 0 })).toEqual({
    paid: 0,
    percent: null,
  });
});
