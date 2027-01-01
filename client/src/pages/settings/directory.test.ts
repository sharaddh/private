import { expect, it, vi } from 'vitest';
import { branchOwner, directoryRows } from './directory';
import type { User, BranchInfo } from '../../types';
import api from '../../api';
vi.mock('../../api', () => ({ default: { get: vi.fn() } }));
const branch = (_id: string): BranchInfo => ({
  _id,
  name: _id,
  code: _id,
  dbName: _id,
  isActive: true,
});
const owner = (name: string, primaryBranchId?: string, ids = ['a', 'b']): User => ({
  _id: name,
  username: name,
  role: 'owner',
  primaryBranchId,
  branches: ids.map(branch),
});
it('matches the primary owner and never guesses between shared logins', () => {
  const a = owner('Ana', 'a'),
    b = owner('Bob', 'b');
  expect(branchOwner([a, b], 'b')).toBe(b);
  expect(branchOwner([a], 'b')).toBeUndefined();
  expect(branchOwner([a, b, owner('Kai', 'a')], 'a')).toBeUndefined();
  expect(branchOwner([owner('Sam', undefined, ['b'])], 'b')?.username).toBe('Sam');
});
it('reads past the first 100 settings records', async () => {
  vi.stubGlobal('localStorage', { getItem: () => 'branch' });
  try {
    vi.mocked(api.get)
      .mockResolvedValueOnce({
        success: true,
        data: Array.from({ length: 100 }, (_, i) => branch(String(i))),
      })
      .mockResolvedValueOnce({ success: true, data: [branch('last')] });
    expect(await directoryRows('/api/branches')).toHaveLength(101);
  } finally {
    vi.unstubAllGlobals();
  }
});
