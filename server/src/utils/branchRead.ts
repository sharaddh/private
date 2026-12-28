import { requireBranchId } from "./scope";

// Only for reads whose results are identical for every authorized user of a branch.
// Discard settled promises so subsequent reads see committed writes.
export function shareBranchRead<A, T>(read: (args: A) => Promise<T>) {
  const pending = new Map<string, Promise<T>>();
  return (args: A): Promise<T> => {
    const key = JSON.stringify([requireBranchId(), args]);
    const current = pending.get(key);
    if (current) return current;
    const result = read(args).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}
