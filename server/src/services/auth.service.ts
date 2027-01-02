import bcrypt from "bcrypt";
import { User } from "../models/user";
import { Branch } from "../models/branch";
import { signAccess, signRefresh, verifyToken } from "../utils/jwt";
import { AppError } from "../middleware/errorHandler";
import { prisma } from "../db/prisma";
import { clearBranchCache } from "../models/db";
import { boundedListArgs, type ListPageParams } from "./listBounds";
import { invalidateUserBranchAccess } from "./branchContext";

interface RegisterData {
  username: string;
  password: string;
  name?: string;
  mobile?: string;
  role?: string;
  branchId?: string;
  branches?: string[];
  primaryBranchId?: string;
}

interface LoginData {
  username: string;
  password: string;
}

interface UpdateProfileData {
  name?: string;
  mobile?: string;
  password?: string;
}

interface UpdateUserData {
  name?: string;
  mobile?: string;
  branches?: string[];
  role?: string;
  password?: string;
  primaryBranchId?: string | null;
}

interface RegisterOwnerBranchData {
  name: string;
  code: string;
  dbName?: string;
  address?: string;
  phone?: string;
  email?: string;
}

interface RegisterOwnerData {
  username: string;
  password: string;
  name?: string;
  mobile?: string;
  branch?: RegisterOwnerBranchData;
}

interface FormattedUser {
  id: string;
  username: string;
  name: string;
  mobile: string;
  role: string;
  primaryBranchId?: string | null;
  branches: Array<{
    id: string;
    name: string;
    code: string;
    dbName: string;
    isActive: boolean;
    settings?: {
      shopName?: string;
      shopAddress?: string;
      shopPhone?: string;
      shopEmail?: string;
      adminWhatsApp?: string;
      logo?: string;
      ownerName?: string;
      ownerPhone?: string;
      ownerEmail?: string;
    };
  }>;
}

interface LoginResult {
  user: FormattedUser;
  access: string;
  refresh: string;
  branchId?: string;
}

async function formatUserWithBranches(user: any): Promise<FormattedUser> {
  const role = user.role as string;

  let branchList: FormattedUser["branches"] = [];

  if (user.branches && Array.isArray(user.branches) && user.branches.length > 0) {
    const branches = user.branches as any[];
    if (typeof branches[0] === "object" && branches[0] !== null) {
      branchList = branches
        .filter((b) => b.isActive)
        .map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          dbName: b.dbName,
          isActive: b.isActive,
          settings: b.settings,
        }));
    } else {
      const branchIds = branches.map((b: any) => (typeof b === "string" ? b : String(b)));
      const docs = await Branch.findMany({
        where: { id: { in: branchIds }, isActive: true },
        select: { id: true, name: true, code: true, dbName: true, isActive: true, settings: true },
      });

      const docMap = new Map(docs.map((b) => [b.id, b]));
      branchList = branchIds
        .map((id) => docMap.get(id))
        .filter((b): b is NonNullable<(typeof docs)[number]> => Boolean(b))
        .map((b) => ({
          id: b.id,
          name: b.name,
          code: b.code,
          dbName: b.dbName,
          isActive: b.isActive,
          settings: b.settings as any,
        }));
    }
  }

  return {
    id: user.id,
    username: user.username,
    name: user.name || "",
    mobile: user.mobile || "",
    role,
    primaryBranchId: user.primaryBranchId ?? undefined,
    branches: branchList,
  };
}

export async function registerUser(
  data: RegisterData,
  requestorRole: string
): Promise<FormattedUser> {
  if (requestorRole !== "owner") {
    throw new AppError(403, "Only admin can create new users");
  }

  if (!data.username?.trim() || !data.password?.trim()) {
    throw new AppError(400, "Username and password required");
  }

  const existing = await User.findFirst({ where: { username: data.username } });
  if (existing) {
    throw new AppError(409, "Username already exists");
  }

  const passwordHash = await bcrypt.hash(data.password, 10);
  const allowedRoles = ["staff", "warehouse"];
  const finalRole = data.role && allowedRoles.includes(data.role) ? data.role : "staff";

  const userBranches =
    finalRole === "staff" && data.branchId ? [data.branchId] : data.branches || [];

  const primaryBranchId =
    data.primaryBranchId ?? (finalRole === "staff" ? data.branchId : undefined);

  const user = await User.create({
    data: {
      username: data.username,
      passwordHash,
      name: data.name || "",
      mobile: data.mobile || "",
      role: finalRole,
      primaryBranchId,
      branches:
        userBranches.length > 0 ? { connect: userBranches.map((id) => ({ id })) } : undefined,
    },
    include: { branches: true },
  });

  return formatUserWithBranches(user);
}

async function findLoginUser(input: string) {
  const username = input.trim();
  const exact = await User.findFirst({ where: { username }, include: { branches: true } });
  if (exact) return exact.role === "archived" ? null : exact;

  // Legacy accounts can differ only by case. Never pick between them.
  const matches = await User.findMany({
    where: { username: { equals: username, mode: "insensitive" } },
    include: { branches: true },
    take: 2,
  });
  return matches.length === 1 &&
    matches[0].role !== "archived" &&
    matches[0].username.toLowerCase() === username.toLowerCase()
    ? matches[0]
    : null;
}

function loginBranch(user: FormattedUser) {
  // The primary relation can outlive branch access or deactivation.
  return (
    user.branches.find((branch) => branch.id === user.primaryBranchId)?.id ?? user.branches[0]?.id
  );
}

export async function loginUser(data: LoginData): Promise<LoginResult> {
  if (!data.username?.trim() || !data.password?.trim()) {
    throw new AppError(400, "Username and password required");
  }

  const user = await findLoginUser(data.username);
  if (!user) {
    throw new AppError(400, "Invalid credentials");
  }

  if (user.role === "staff") {
    throw new AppError(403, "Staff must use the staff login page");
  }

  const match = await bcrypt.compare(data.password, user.passwordHash);
  if (!match) {
    throw new AppError(400, "Invalid credentials");
  }

  const formatted = await formatUserWithBranches(user);
  const selectedBranchId = loginBranch(formatted);

  const access = signAccess({
    sub: user.id,
    username: user.username,
    role: user.role,
  });
  const refresh = signRefresh({ sub: user.id });

  return {
    user: formatted,
    access,
    refresh,
    branchId: selectedBranchId,
  };
}

export async function staffLogin(data: LoginData): Promise<LoginResult> {
  if (!data.username?.trim() || !data.password?.trim()) {
    throw new AppError(400, "Username and password required");
  }

  const user = await findLoginUser(data.username);
  if (!user) {
    throw new AppError(400, "Invalid credentials");
  }

  if (user.role !== "staff") {
    throw new AppError(403, "Admins must use the admin login page");
  }

  const match = await bcrypt.compare(data.password, user.passwordHash);
  if (!match) {
    throw new AppError(400, "Invalid credentials");
  }

  const formatted = await formatUserWithBranches(user);
  const branchId = loginBranch(formatted);
  if (!branchId) {
    throw new AppError(403, "Your account has not been assigned to any branch. Contact admin.");
  }

  const access = signAccess({
    sub: user.id,
    username: user.username,
    role: user.role,
  });
  const refresh = signRefresh({ sub: user.id });

  return {
    user: formatted,
    access,
    refresh,
    branchId,
  };
}

export async function warehouseLogin(data: LoginData): Promise<LoginResult> {
  if (!data.username?.trim() || !data.password?.trim()) {
    throw new AppError(400, "Username and password required");
  }

  const user = await findLoginUser(data.username);
  if (!user) {
    throw new AppError(400, "Invalid credentials");
  }

  if (user.role !== "owner") {
    throw new AppError(403, "Access denied. Only owners can access the warehouse.");
  }

  const match = await bcrypt.compare(data.password, user.passwordHash);
  if (!match) {
    throw new AppError(400, "Invalid credentials");
  }

  const access = signAccess({
    sub: user.id,
    username: user.username,
    role: user.role,
  });
  const refresh = signRefresh({ sub: user.id });
  const formatted = await formatUserWithBranches(user);

  return {
    user: formatted,
    access,
    refresh,
  };
}

export async function registerOwner(
  data: RegisterOwnerData,
  requestorRole: string
): Promise<FormattedUser> {
  if (!data.username?.trim() || !data.password?.trim()) {
    throw new AppError(400, "Username and password required");
  }

  const existing = await User.findFirst({ where: { username: data.username } });
  if (existing) {
    throw new AppError(409, "Username already exists");
  }

  const ownerCount = await User.count({ where: { role: "owner" } });
  if (ownerCount > 0 && requestorRole !== "owner") {
    throw new AppError(403, "Only owners can create new owners");
  }

  let branchInput: RegisterOwnerBranchData | undefined;
  if (data.branch) {
    const name = data.branch.name?.trim();
    const code = data.branch.code?.trim();
    if (!name || !code) {
      throw new AppError(400, "Branch name and code are required");
    }

    const existingBranch = await Branch.findFirst({ where: { code } });
    if (existingBranch) {
      throw new AppError(409, "Branch code already exists");
    }

    const slug = code
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
    const dbName = data.branch.dbName?.trim() || `kmj_${slug || "branch"}`;

    const existingDb = await Branch.findFirst({ where: { dbName } });
    if (existingDb) {
      throw new AppError(409, "Database name already exists");
    }

    branchInput = {
      ...data.branch,
      name,
      code,
      dbName,
      address: data.branch.address || "",
      phone: data.branch.phone || "",
      email: data.branch.email || "",
    };
  }

  const passwordHash = await bcrypt.hash(data.password, 10);
  let createdBranchId = "";

  const user = await prisma.$transaction(async (tx) => {
    if (requestorRole !== "owner") {
      // Serialize bootstrap attempts and recheck after acquiring the lock.
      await tx.$executeRaw`LOCK TABLE "users" IN SHARE ROW EXCLUSIVE MODE`;
      if (await tx.user.count({ where: { role: "owner" } })) {
        throw AppError.forbidden("Only owners can create new owners");
      }
    }
    const created = await tx.user.create({
      data: {
        username: data.username,
        passwordHash,
        name: data.name || "",
        mobile: data.mobile || "",
        role: "owner",
      },
    });

    const branch = branchInput;
    if (!branch) {
      return tx.user.findUniqueOrThrow({
        where: { id: created.id },
        include: { branches: true },
      });
    }

    const newBranch = await tx.branch.create({
      data: {
        name: branch.name,
        code: branch.code,
        dbName: branch.dbName!,
        address: branch.address || "",
        phone: branch.phone || "",
        email: branch.email || "",
        settings: {
          shopName: branch.name,
          shopAddress: branch.address || "",
          shopPhone: branch.phone || "",
          shopEmail: branch.email || "",
          ownerName: data.name || "",
          ownerPhone: data.mobile || "",
        },
      },
    });
    createdBranchId = newBranch.id;

    await tx.user.update({
      where: { id: created.id },
      data: {
        primaryBranchId: newBranch.id,
        branches: { connect: [{ id: newBranch.id }] },
      },
    });

    return tx.user.findUniqueOrThrow({
      where: { id: created.id },
      include: { branches: true },
    });
  });

  if (createdBranchId && branchInput) {
    try {
      const settings = {
        shopName: branchInput.name,
        shopAddress: branchInput.address || "",
        shopPhone: branchInput.phone || "",
        shopEmail: branchInput.email || "",
        adminWhatsApp: data.mobile || "",
      };
      await prisma.settings.upsert({
        where: { branchId: createdBranchId },
        create: { branchId: createdBranchId, ...settings },
        update: settings,
      });
    } catch {
      // Settings sync is non-fatal; the branch itself was created.
    }
    clearBranchCache();
  }

  return formatUserWithBranches(user);
}

export async function refreshToken(refreshTokenStr: string): Promise<{ access: string }> {
  if (!refreshTokenStr) {
    throw new AppError(400, "Refresh token required");
  }

  let payload: { sub: string };
  try {
    payload = verifyToken<{ sub: string }>(refreshTokenStr, "refresh");
  } catch {
    throw AppError.unauthorized("Invalid refresh token");
  }
  const user = await User.findUnique({ where: { id: payload.sub } });
  if (!user || user.role === "archived") {
    throw new AppError(404, "User not found");
  }

  const access = signAccess({
    sub: user.id,
    username: user.username,
    role: user.role,
  });

  return { access };
}

export async function getProfile(userId: string): Promise<FormattedUser> {
  const user = await User.findUnique({
    where: { id: userId },
    include: { branches: true },
  });
  if (!user || user.role === "archived") {
    throw new AppError(404, "User not found");
  }
  return formatUserWithBranches(user);
}

export async function updateProfile(
  userId: string,
  data: UpdateProfileData
): Promise<FormattedUser> {
  const update: Record<string, unknown> = {};
  if (data.name !== undefined) update.name = data.name;
  if (data.mobile !== undefined) update.mobile = data.mobile;
  if (data.password?.trim()) {
    update.passwordHash = await bcrypt.hash(data.password, 10);
  }

  let user;
  try {
    user = await User.update({
      where: { id: userId },
      data: update as any,
      include: { branches: true },
    });
  } catch {
    user = null;
  }
  if (!user) {
    throw new AppError(404, "User not found");
  }

  await invalidateUserBranchAccess(userId);
  return formatUserWithBranches(user);
}

export async function updateUser(
  userId: string,
  data: UpdateUserData,
  requestorRole: string
): Promise<FormattedUser> {
  if (requestorRole !== "owner") {
    throw new AppError(403, "Access denied");
  }

  const updateData: Record<string, unknown> = {};
  if (data.branches !== undefined) {
    updateData.branches = { set: data.branches.map((id) => ({ id })) };
  }
  if (data.primaryBranchId !== undefined) {
    updateData.primaryBranchId = data.primaryBranchId;
  }
  if (data.name !== undefined) updateData.name = data.name;
  if (data.mobile !== undefined) updateData.mobile = data.mobile;
  if (data.password?.trim()) {
    updateData.passwordHash = await bcrypt.hash(data.password, 10);
  }

  let user;
  try {
    user = await User.update({
      where: { id: userId, role: { not: "archived" } },
      data: updateData as any,
      include: { branches: true },
    });
  } catch {
    user = null;
  }
  if (!user) {
    throw new AppError(404, "User not found");
  }

  await invalidateUserBranchAccess(userId);
  return formatUserWithBranches(user);
}

export async function listUsers(
  requestorRole: string,
  page: ListPageParams = {}
): Promise<FormattedUser[]> {
  if (requestorRole !== "owner") {
    throw new AppError(403, "Only admin can list users");
  }

  const { take, skip } = boundedListArgs(page);
  const users = await User.findMany({
    where: { role: { not: "archived" } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      role: true,
      username: true,
      name: true,
      mobile: true,
      primaryBranchId: true,
      branches: { select: { id: true, isActive: true, code: true, name: true, dbName: true } },
    },
    take,
    skip,
  });

  return Promise.all(users.map((u) => formatUserWithBranches(u)));
}

export async function listWarehouseUsers(
  requestorRole: string,
  page: ListPageParams = {}
): Promise<
  Array<{
    id: string;
    username: string;
    name: string;
    mobile: string;
    role: string;
    createdAt: Date;
  }>
> {
  if (requestorRole !== "owner") {
    throw new AppError(403, "Access denied");
  }

  const { take, skip } = boundedListArgs(page);
  const users = await User.findMany({
    where: { role: "owner" },
    orderBy: { createdAt: "desc" },
    take,
    skip,
  });

  return users.map((u) => ({
    id: u.id,
    username: u.username,
    name: u.name,
    mobile: u.mobile,
    role: u.role,
    createdAt: u.createdAt,
  }));
}

export async function deleteUser(
  targetId: string,
  requestorRole: string,
  requestorUserId: string
): Promise<void> {
  if (requestorRole !== "owner") {
    throw new AppError(403, "Access denied");
  }

  const target = await User.findUnique({ where: { id: targetId } });
  if (!target) {
    throw new AppError(404, "User not found");
  }

  if (target.role === "owner" || target.role === "archived") {
    throw new AppError(400, "Owner accounts cannot be deleted");
  }

  if (target.id === requestorUserId) {
    throw new AppError(400, "Cannot delete yourself");
  }

  await prisma.$transaction(async (tx) => {
    // Children first (all RESTRICT, no cascade):
    const withdrawals = await tx.withdrawal.findMany({
      where: { userId: targetId },
      select: { id: true },
    });
    const withdrawalIds = withdrawals.map((w) => w.id);
    if (withdrawalIds.length) {
      await tx.withdrawalItem.deleteMany({ where: { withdrawalId: { in: withdrawalIds } } });
    }
    await tx.withdrawal.deleteMany({ where: { userId: targetId } });

    const shopWithdrawals = await tx.shopLensWithdrawal.findMany({
      where: { userId: targetId },
      select: { id: true },
    });
    const shopWithdrawalIds = shopWithdrawals.map((w) => w.id);
    if (shopWithdrawalIds.length) {
      await tx.shopLensWithdrawalItem.deleteMany({
        where: { withdrawalId: { in: shopWithdrawalIds } },
      });
    }
    await tx.shopLensWithdrawal.deleteMany({ where: { userId: targetId } });

    await tx.cartItem.deleteMany({ where: { userId: targetId } });
    await tx.shopCartItem.deleteMany({ where: { userId: targetId } });

    await tx.user.delete({ where: { id: targetId } });
  });

  await invalidateUserBranchAccess(targetId);
}
