import { useState, useEffect, useCallback } from 'react';
import { readScopedRows } from '../services/pages';

export function useScopedList<T extends { _id: string }>(
  path: string,
  filters: Parameters<typeof readScopedRows>[1],
  enabled = true
) {
  const key = JSON.stringify(filters);
  const [attempt, setAttempt] = useState(0);
  const [list, setList] = useState<T[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setList([]);
    readScopedRows<T>(path, JSON.parse(key), controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setList(rows);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [path, key, attempt, enabled]);
  return { list, setList, loading, failed, retry };
}
