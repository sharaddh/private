import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatCollectionTime, formatShopDate, shopDay, validCollectionDay } from './date';

describe('shop collection day', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses Indian midnight for today and yesterday across a year boundary', () => {
    expect(shopDay(0, new Date('2025-12-31T18:29:59Z'))).toBe('2025-12-31');
    const midnight = new Date('2025-12-31T18:30:00Z');
    expect(shopDay(0, midnight)).toBe('2026-01-01');
    expect(shopDay(-1, midnight)).toBe('2025-12-31');
  });

  it('accepts today and past calendar dates and rejects future or invalid days', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-02-28T18:30:00Z'));
    expect(validCollectionDay('2025-03-01')).toBe(true);
    expect(validCollectionDay('2024-02-29')).toBe(true);
    for (const value of ['2025-03-02', '2025-02-29', '', 'invalid']) {
      expect(validCollectionDay(value)).toBe(false);
    }
  });

  it('displays a backdated receipt without an invented time', () => {
    expect(formatCollectionTime('2025-06-01T18:30:00Z')).toBe(formatShopDate('2025-06-02'));
    expect(formatCollectionTime('2025-06-01T18:31:00Z')).toContain('12:01');
    expect(formatCollectionTime('')).toBe('—');
  });
});
