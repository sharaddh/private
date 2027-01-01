import api from '../../api';
import type { User } from '../../types';

export async function directoryRows<T extends { _id: string }>(path: string) {
  const limit = 100;
  const result: T[] = [];
  const seen = new Set<string>();
  const branch = localStorage.getItem('currentBranchId');
  for (let page = 1; ; page++) {
    const res = await api.get<T[]>(path + '?limit=' + limit + '&page=' + page);
    if (
      !res.success ||
      !Array.isArray(res.data) ||
      branch !== localStorage.getItem('currentBranchId')
    )
      throw new Error('Directory unavailable');
    for (const row of res.data) {
      if (!row._id || seen.has(row._id)) throw new Error('Directory changed');
      seen.add(row._id);
      result.push(row);
    }
    if (res.data.length < limit) return result;
  }
}
export function branchOwner(users: User[], id: string) {
  const owners = users.filter((u) => u.role === 'owner' && u.branches.some((b) => b._id === id));
  const primary = owners.filter((u) => u.primaryBranchId === id);
  const matches = primary.length
    ? primary
    : owners.filter((u) => !u.primaryBranchId && u.branches.length === 1);
  return matches.length === 1 ? matches[0] : undefined;
}
