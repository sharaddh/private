import { prisma } from "../db/prisma";
import { CACHE_TTL, cacheDelete, cacheGet, cacheSet } from "./cache";

export interface UserBranchAccess {
  role: string;
  allowedBranchIds: string[];
  primaryBranchId: string | null;
}

export interface BranchMeta {
  id: string;
  name: string;
  dbName: string;
  isActive: boolean;
}

function userAccessKey(userId: string): string {
  return `ctx:account:v2:${userId}`;
}

function branchMetaKey(branchId: string): string {
  return `ctx:branch:${branchId}`;
}

/**
 * Resolves the branches a user may access. Cached for a short, invalidated
 * window so cache HITs do not pay a database round trip on every request.
 * Authorization is still enforced on every request from this trusted context.
 */
export async function getUserBranchAccess(userId: string): Promise<UserBranchAccess | null> {
  const key = userAccessKey(userId);
  const cached = await cacheGet<UserBranchAccess>(key);
  if (cached) return cached;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { role: true, primaryBranchId: true, branches: { select: { id: true } } },
  });
  if (!user || user.role === "archived") return null;

  const access: UserBranchAccess = {
    role: user.role,
    allowedBranchIds: (user.branches ?? []).map((branch) => branch.id),
    primaryBranchId: user.primaryBranchId ?? null,
  };
  await cacheSet(key, access, CACHE_TTL.userPermissions);
  return access;
}

export async function getBranchMeta(branchId: string): Promise<BranchMeta | null> {
  const key = branchMetaKey(branchId);
  const cached = await cacheGet<BranchMeta>(key);
  if (cached) return cached;

  const branch = await prisma.branch.findUnique({ where: { id: branchId } });
  if (!branch) return null;

  const meta: BranchMeta = {
    id: branch.id,
    name: branch.name,
    dbName: branch.dbName,
    isActive: branch.isActive,
  };
  await cacheSet(key, meta, CACHE_TTL.branchContext);
  return meta;
}

export async function invalidateUserBranchAccess(userId: string): Promise<void> {
  await cacheDelete(userAccessKey(userId));
}

export async function invalidateBranchMeta(branchId: string): Promise<void> {
  await cacheDelete(branchMetaKey(branchId));
}
