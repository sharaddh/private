import { requireBranchId } from "./scope";

// Only for reads whose results are identical for every authorized user of a branch.
// Discard settled promises so subsequent reads see committed writes.
export function shareBranchRead<A, T>(read: (args: A) => Promise<T>) {
  return shareScopedRead(requireBranchId, read);
}

// Only for the owner-only warehouse summary, which spans the same active
// branches for every owner. Route authentication still runs for each request.
export function shareWarehouseRead<A, T>(read: (args: A) => Promise<T>) {
  return shareScopedRead(() => "warehouse", read);
}

function shareScopedRead<A, T>(scope: () => string, read: (args: A) => Promise<T>) {
  const pending = new Map<string, Promise<T>>();
  return (args: A): Promise<T> => {
    const key = JSON.stringify([scope(), args]);
    const current = pending.get(key);
    if (current) return current;
    const result = read(args).finally(() => pending.delete(key));
    pending.set(key, result);
    return result;
  };
}
