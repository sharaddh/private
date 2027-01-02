import bcrypt from "bcrypt";
import { prisma, type Prisma } from "../db/prisma";
import { Branch } from "../models/branch";
import { User } from "../models/user";
import { clearBranchCache } from "../models/db";
import { AppError } from "../middleware/errorHandler";

import { boundedListArgs, type ListPageParams } from "./listBounds";
import { invalidateBranchMeta } from "./branchContext";

interface BranchData {
  name?: string;
  code?: string;
  address?: string;
  phone?: string;
  email?: string;
  dbName?: string;
  isActive?: boolean;
  ownerName?: string;
  ownerPhone?: string;
  ownerEmail?: string;
  ownerUsername?: string;
  ownerPassword?: string;
  logo?: string;
  settings?: Record<string, unknown>;
}

async function syncBranchShopSettings(
  tx: Prisma.TransactionClient,
  branch: Prisma.BranchGetPayload<true>
) {
  const s = (branch.settings || {}) as Record<string, unknown>;
  const text = (key: string) => (typeof s[key] === "string" ? (s[key] as string) : "");
  const shop = {
    shopName: text("shopName") || branch.name,
    shopAddress: text("shopAddress") || branch.address || "",
    shopPhone: text("shopPhone") || branch.phone || "",
    shopEmail: text("shopEmail") || branch.email || "",
    adminWhatsApp: text("ownerPhone"),
    logo: text("logo"),
  };
  await tx.settings.upsert({
    where: { branchId: branch.id },
    create: { branchId: branch.id, ...shop },
    update: shop,
  });
}

const UPDATE_WHITELIST = [
  "name",
  "code",
  "address",
  "phone",
  "email",
  "dbName",
  "isActive",
  "settings",
] as const;

export async function listActiveBranches(page: ListPageParams = {}) {
  const { take, skip } = boundedListArgs(page);
  return Branch.findMany({
    where: { isActive: true },
    select: { name: true, code: true, address: true, phone: true, email: true, isActive: true },
    orderBy: { name: "asc" },
    take,
    skip,
  });
}

export async function listAllBranches(page: ListPageParams = {}) {
  const { take, skip } = boundedListArgs(page);
  return Branch.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], take, skip });
}

export async function getBranchById(id: string) {
  const branch = await Branch.findUnique({ where: { id } });
  if (!branch) throw new AppError(404, "Branch not found");
  return branch;
}

export async function createBranch(data: BranchData) {
  if (!data.name?.trim()) throw new AppError(400, "Branch name is required");
  if (!data.code?.trim()) throw new AppError(400, "Branch code is required");
  if (!data.dbName?.trim()) throw new AppError(400, "Database name is required");
  if (!data.ownerUsername?.trim()) throw new AppError(400, "Owner username is required");
  if (!data.ownerPassword?.trim()) throw new AppError(400, "Owner password is required");

  const existing = await Branch.findFirst({
    where: { OR: [{ code: data.code }, { dbName: data.dbName }] },
  });
  if (existing) {
    if (existing.code === data.code) throw new AppError(409, "Branch code already exists");
    if (existing.dbName === data.dbName) throw new AppError(409, "Database name already exists");
  }

  const existingUser = await User.findFirst({
    where: { username: { equals: data.ownerUsername.trim(), mode: "insensitive" } },
  });
  if (existingUser) throw new AppError(409, "Owner username already exists");

  const passwordHash = await bcrypt.hash(data.ownerPassword, 10);
  const branch = await prisma.$transaction(async (tx) => {
    const branch = await tx.branch.create({
      data: {
        name: data.name!,
        code: data.code!,
        dbName: data.dbName!,
        address: data.address || "",
        phone: data.phone || "",
        email: data.email || "",
        settings: {
          shopName: data.name || "",
          shopAddress: data.address || "",
          shopPhone: data.phone || "",
          shopEmail: data.email || "",
          logo: data.logo || "",
          ownerName: data.ownerName || "",
          ownerPhone: data.ownerPhone || "",
          ownerEmail: data.ownerEmail || "",
        },
      },
    });

    await syncBranchShopSettings(tx, branch);
    await tx.user.create({
      data: {
        username: data.ownerUsername!.trim(),
        passwordHash,
        name: data.ownerName || "",
        mobile: data.ownerPhone || "",
        role: "owner",
        primaryBranchId: branch.id,
        branches: { connect: [{ id: branch.id }] },
      },
    });

    return branch;
  });
  clearBranchCache();
  await invalidateBranchMeta(branch.id);
  return branch;
}

export async function updateBranch(id: string, data: Record<string, unknown>) {
  const incomingSettings =
    data.settings && typeof data.settings === "object"
      ? (data.settings as Record<string, unknown>)
      : undefined;

  const filtered: Record<string, unknown> = {};
  for (const key of UPDATE_WHITELIST) {
    if (key in data) {
      filtered[key] = data[key];
    }
  }

  if (filtered.code) {
    const existing = await Branch.findFirst({
      where: { code: filtered.code as string, id: { not: id } },
    });
    if (existing) throw new AppError(409, "Branch code already exists");
  }
  if (filtered.dbName) {
    const existing = await Branch.findFirst({
      where: { dbName: filtered.dbName as string, id: { not: id } },
    });
    if (existing) throw new AppError(409, "Database name already exists");
  }

  const username = typeof data.ownerUsername === "string" ? data.ownerUsername.trim() : undefined;
  if (username === "") throw new AppError(400, "Enter an owner username");
  const passwordHash = data.ownerPassword
    ? await bcrypt.hash(data.ownerPassword as string, 10)
    : undefined;
  const branch = await prisma.$transaction(async (tx) => {
    const existing = await tx.branch.findUnique({ where: { id }, select: { settings: true } });
    if (!existing) throw new AppError(404, "Branch not found");
    const ownerName = typeof data.ownerName === "string" ? data.ownerName.trim() : undefined;
    if (username || passwordHash || (data.expectedOwnerId && ownerName !== undefined)) {
      const linked = await tx.user.findMany({
        where: { role: "owner", branches: { some: { id } } },
        select: {
          id: true,
          primaryBranchId: true,
          branches: { select: { id: true }, where: { isActive: true } },
        },
      });
      const primary = linked.filter((u) => u.primaryBranchId === id);
      const candidates = primary.length
        ? primary
        : linked.filter(
            (u) => !u.primaryBranchId && u.branches.length === 1 && u.branches[0].id === id
          );
      if (candidates.length !== 1)
        throw new AppError(
          409,
          "This branch needs a unique primary owner before editing login details."
        );
      const ownerId = candidates[0].id;
      if (data.expectedOwnerId && data.expectedOwnerId !== ownerId)
        throw new AppError(
          409,
          "The owner changed. Refresh the branch list before editing this login."
        );
      if (
        username &&
        (await tx.user.findFirst({
          where: { username: { equals: username, mode: "insensitive" }, id: { not: ownerId } },
          select: { id: true },
        }))
      )
        throw new AppError(409, "Owner username already exists");
      await tx.user.update({
        where: {
          id: ownerId,
          role: "owner",
          primaryBranchId: candidates[0].primaryBranchId,
          branches: { some: { id } },
        },
        data: { username, passwordHash, name: ownerName, primaryBranchId: id },
      });
      if (
        Object.keys(data).every((field) =>
          ["ownerPassword", "expectedOwnerId", "ownerUsername"].includes(field)
        )
      )
        return tx.branch.findUniqueOrThrow({ where: { id } });
    }
    const settings = { ...((existing.settings as Record<string, unknown>) || {}) };
    const fields = {
      name: "shopName",
      address: "shopAddress",
      phone: "shopPhone",
      email: "shopEmail",
      ownerName: "ownerName",
      ownerPhone: "ownerPhone",
      ownerEmail: "ownerEmail",
      logo: "logo",
    };
    for (const [field, key] of Object.entries(fields))
      if (typeof data[field] === "string") settings[key] = data[field];
    const updated = await tx.branch.update({
      where: { id },
      data: {
        ...filtered,
        settings: { ...settings, ...incomingSettings } as Prisma.InputJsonObject,
      },
    });
    await syncBranchShopSettings(tx, updated);
    return updated;
  });
  clearBranchCache();
  await invalidateBranchMeta(id);
  return branch;
}

export async function deleteBranch(id: string) {
  const branch = await Branch.update({ where: { id }, data: { isActive: false } });
  if (!branch) throw new AppError(404, "Branch not found");
  clearBranchCache();
  await invalidateBranchMeta(id);
  return branch;
}
