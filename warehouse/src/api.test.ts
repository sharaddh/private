import { afterEach, expect, it, vi } from 'vitest';
import api from './api';

afterEach(() => {
  vi.unstubAllGlobals();
});

it('shares a successful retry across 1000 concurrent reads in one tab', async () => {
  const fetchMock = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(Response.json({ success: true, data: 42 }));
  vi.stubGlobal('fetch', fetchMock);
  const results = await Promise.all(Array.from({ length: 1000 }, () => api.get('/stock')));
  expect(results.every((result) => result.data === 42)).toBe(true);
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('does not replay a stock change on timeout', async () => {
  const fetchMock = vi.fn().mockRejectedValue(new DOMException('timeout', 'AbortError'));
  vi.stubGlobal('fetch', fetchMock);
  expect((await api.post('/stock', {})).success).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
