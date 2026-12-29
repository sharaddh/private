import { warehouseTransaction } from "./warehouseTransaction";
import { prisma, type Prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { getPriceForPower } from "./lensStock.service";
import { boundedListArgs, type ListPageParams } from "./listBounds";

const CartItem = prisma.cartItem;
const LensStock = prisma.warehouseLensStock;
const Withdrawal = prisma.withdrawal;

function getAvailableStock(stock: any, lensType: string, powerKey: string): number {
  const q = (stock?.quantities as Record<string, Record<string, number>>) || {};
  return q[lensType]?.[powerKey] || 0;
}

function pairStr(v: number): string {
  return `${Math.round((v / 2) * 2) / 2}p`;
}

function withId(row: any) {
  if (!row) return row;
  return { ...row, _id: row.id };
}

function stockError(coating: string, powerKey: string, available: number): string {
  return `${coating} ${powerKey}: only ${pairStr(available)} in stock`;
}

export async function getCartItems(userId: string) {
  const items = await CartItem.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
  const coatingToStock = await loadStocks(items.map((item) => item.coating));
  return items.map((item) =>
    withId({
      ...item,
      available: getAvailableStock(coatingToStock.get(item.coating), item.lensType, item.powerKey),
    })
  );
}

export async function getCartCount(userId: string) {
  return CartItem.count({ where: { userId } });
}

export async function addToCart(
  userId: string,
  coating: string,
  lensType: string,
  powerKey: string,
  quantity: number = 1,
  fogMark: string = ""
) {
  return warehouseTransaction(async (tx) => {
    const qty = Math.max(1, Math.floor(Number(quantity) || 1));
    const stock = await tx.warehouseLensStock.findFirst({ where: { coating } });
    if (!stock) throw new AppError(400, `${coating}: lens stock not found`);
    const price = getPriceForPower(stock, powerKey);
    const available = getAvailableStock(stock, lensType, powerKey);
    const existing = await tx.cartItem.findFirst({
      where: { userId, coating, lensType, powerKey },
    });
    if (existing) {
      const total = existing.quantity + qty;
      if (total > available) throw new AppError(400, stockError(coating, powerKey, available));
      const data: { quantity: number; price: number; fogMark?: string } = {
        quantity: total,
        price,
      };
      if (fogMark) data.fogMark = fogMark;
      const updated = await tx.cartItem.update({ where: { id: existing.id }, data });
      return withId({ ...updated, available });
    }
    if (qty > available) throw new AppError(400, stockError(coating, powerKey, available));
    const item = await tx.cartItem.create({
      data: { userId, coating, lensType, powerKey, quantity: qty, price, fogMark },
    });
    return withId({ ...item, available });
  });
}

export async function updateCartItem(
  userId: string,
  itemId: string,
  quantity?: number,
  fogMark?: string
) {
  if (quantity !== undefined && quantity < 1)
    throw new AppError(400, "Quantity must be at least 1");
  const item = await CartItem.findFirst({ where: { id: itemId, userId } });
  if (!item) throw new AppError(404, "Cart item not found");
  const stock = await LensStock.findFirst({ where: { coating: item.coating } });
  if (!stock) throw new AppError(400, `${item.coating}: lens stock not found`);
  const available = getAvailableStock(stock, item.lensType, item.powerKey);
  if (quantity !== undefined) {
    if (quantity > available)
      throw new AppError(400, stockError(item.coating, item.powerKey, available));
  }
  const data: Record<string, any> = {};
  if (quantity !== undefined) data.quantity = Math.floor(quantity);
  if (typeof fogMark === "string") data.fogMark = fogMark;
  if (Object.keys(data).length > 0) {
    const updated = await CartItem.update({ where: { id: itemId }, data });
    return withId({ ...updated, available });
  }
  return withId({ ...item, available });
}

export async function removeCartItem(userId: string, itemId: string) {
  const item = await CartItem.findFirst({ where: { id: itemId, userId } });
  if (!item) throw new AppError(404, "Cart item not found");
  await CartItem.delete({ where: { id: itemId } });
  return withId(item);
}

export async function clearCart(userId: string) {
  await CartItem.deleteMany({ where: { userId } });
}

export async function withdrawCart(userId: string, username: string) {
  return warehouseTransaction(async (tx) => {
    const items = await tx.cartItem.findMany({ where: { userId } });
    if (items.length === 0) throw new AppError(400, "Cart is empty");

    const stocks = await tx.warehouseLensStock.findMany({
      where: { coating: { in: [...new Set(items.map((item) => item.coating))] } },
    });
    const byCoating = new Map(stocks.map((stock) => [stock.coating, stock]));
    const completed: string[] = [];
    const changed = new Set<string>();
    const errors: string[] = [];
    const withdrawnItems: {
      coating: string;
      lensType: string;
      powerKey: string;
      quantity: number;
      price: number;
      fogMark?: string;
    }[] = [];
    let totalQuantity = 0;
    let totalPrice = 0;

    for (const item of items) {
      const lensStock = byCoating.get(item.coating);
      if (!lensStock) {
        errors.push(`${item.coating}: lens stock not found`);
        continue;
      }

      const q = (lensStock.quantities as Record<string, Record<string, number>>) || {};
      const current = q[item.lensType]?.[item.powerKey] || 0;

      if (current <= 0) {
        errors.push(`${item.coating} ${item.powerKey}: no stock available`);
        continue;
      }
      if (item.quantity > current) {
        errors.push(`${item.coating} ${item.powerKey}: only ${pairStr(current)} in stock`);
        continue;
      }

      if (!q[item.lensType]) q[item.lensType] = {};
      q[item.lensType][item.powerKey] = current - item.quantity;

      completed.push(item.id);
      changed.add(item.coating);

      const price = item.price ?? (lensStock.price as number) ?? 0;
      withdrawnItems.push({
        coating: item.coating,
        lensType: item.lensType,
        powerKey: item.powerKey,
        quantity: item.quantity,
        price,
        fogMark: item.fogMark || undefined,
      });
      totalQuantity += item.quantity;
      totalPrice += price * (item.quantity / 2);
    }

    if (withdrawnItems.length > 0) {
      for (const coating of [...changed].sort()) {
        const row = byCoating.get(coating)!;
        await tx.warehouseLensStock.update({
          where: { id: row.id },
          data: { quantities: row.quantities as Prisma.InputJsonValue },
        });
      }
      await tx.withdrawal.create({
        data: {
          userId,
          username,
          totalQuantity,
          totalPrice,
          items: {
            create: withdrawnItems.map((it) => ({
              coating: it.coating,
              lensType: it.lensType,
              powerKey: it.powerKey,
              quantity: it.quantity,
              price: it.price,
              fogMark: it.fogMark || "",
            })),
          },
        },
      });
    }

    await tx.cartItem.deleteMany({ where: { userId, id: { in: completed } } });

    return { withdrawn: withdrawnItems.length, totalQuantity, completed, errors };
  });
}

export async function getWithdrawals(userId: string, page: ListPageParams = {}) {
  const { take, skip } = boundedListArgs(page);
  const withdrawals = await Withdrawal.findMany({
    where: { userId },
    orderBy: { withdrawnAt: "desc" },
    include: { items: true },
    take,
    skip,
  });
  return attachAvailable(withdrawals);
}

export async function getAllWithdrawals(page: ListPageParams = {}) {
  const { take, skip } = boundedListArgs(page, 200);
  const withdrawals = await Withdrawal.findMany({
    orderBy: { withdrawnAt: "desc" },
    include: { items: true },
    take,
    skip,
  });
  return attachAvailable(withdrawals);
}

async function loadStocks(coatings: string[]) {
  if (!coatings.length) return new Map();
  const stocks = await LensStock.findMany({
    where: { coating: { in: [...new Set(coatings)] } },
    select: { coating: true, quantities: true },
  });
  return new Map(stocks.map((stock) => [stock.coating, stock]));
}

async function attachAvailable(
  withdrawals: Prisma.WithdrawalGetPayload<{ include: { items: true } }>[]
) {
  const stocks = await loadStocks(withdrawals.flatMap((w) => w.items.map((item) => item.coating)));
  return withdrawals.map((w) =>
    withId({
      ...w,
      user: w.userId,
      items: w.items.map((item) => ({
        ...item,
        available: getAvailableStock(stocks.get(item.coating), item.lensType, item.powerKey),
      })),
    })
  );
}

export async function deleteWithdrawal(userId: string, id: string) {
  return warehouseTransaction((tx) => restoreWithdrawal(tx, userId, id));
}
async function restoreWithdrawal(tx: Prisma.TransactionClient, userId: string, id: string) {
  const withdrawal = await tx.withdrawal.findFirst({
    where: { id, userId },
    include: { items: true },
  });
  if (!withdrawal) throw new AppError(404, "Withdrawal not found");

  const coatingCache = new Map<string, any>();
  for (const it of withdrawal.items || []) {
    if (!it.coating || !it.lensType || !it.powerKey || it.quantity <= 0) continue;
    if (!coatingCache.has(it.coating)) {
      coatingCache.set(
        it.coating,
        await tx.warehouseLensStock.findFirst({ where: { coating: it.coating } })
      );
    }
    const lensStock = coatingCache.get(it.coating);
    if (!lensStock)
      throw new AppError(409, "Restore the missing coating before deleting this withdrawal");
    const q = (lensStock.quantities as Record<string, Record<string, number>>) || {};
    if (!q[it.lensType]) q[it.lensType] = {};
    q[it.lensType][it.powerKey] = (q[it.lensType][it.powerKey] || 0) + it.quantity;
    await tx.warehouseLensStock.update({ where: { id: lensStock.id }, data: { quantities: q } });
  }

  await tx.withdrawalItem.deleteMany({ where: { withdrawalId: id } });
  await tx.withdrawal.delete({ where: { id } });
  return withId(withdrawal);
}

export async function markWithdrawalPaid(userId: string, id: string, paid: boolean = true) {
  const withdrawal = await Withdrawal.findFirst({ where: { id, userId } });
  if (!withdrawal) throw new AppError(404, "Withdrawal not found");
  const updated = await Withdrawal.update({
    where: { id },
    data: { paid: Boolean(paid), paidAt: paid ? new Date() : null },
    include: { items: true },
  });
  return withId(updated);
}

export async function updateWithdrawal(
  userId: string,
  id: string,
  items: {
    coating: string;
    lensType: string;
    powerKey: string;
    quantity: number;
    fogMark?: string;
  }[]
) {
  return warehouseTransaction(async (tx) => {
    const withdrawal = await tx.withdrawal.findFirst({
      where: { id, userId },
      include: { items: true },
    });
    if (!withdrawal) throw new AppError(404, "Withdrawal not found");

    const normalized: {
      coating: string;
      lensType: string;
      powerKey: string;
      quantity: number;
      fogMark?: string;
    }[] = [];
    for (const it of items || []) {
      if (!it || !it.coating || !it.lensType || !it.powerKey) continue;
      const qty = Math.max(0, Math.floor(Number(it.quantity) || 0));
      if (qty === 0) continue;
      normalized.push({
        coating: it.coating,
        lensType: it.lensType,
        powerKey: it.powerKey,
        quantity: qty,
        fogMark: it.fogMark || "",
      });
    }

    if (normalized.length === 0) {
      return restoreWithdrawal(tx, userId, id);
    }

    const oldMap = new Map<string, number>();
    for (const it of withdrawal.items || []) {
      const key = `${it.coating}|${it.lensType}|${it.powerKey}`;
      oldMap.set(key, (oldMap.get(key) || 0) + it.quantity);
    }
    const newMap = new Map<string, number>();
    for (const it of normalized) {
      const key = `${it.coating}|${it.lensType}|${it.powerKey}`;
      newMap.set(key, (newMap.get(key) || 0) + it.quantity);
    }

    const allKeys = new Set([...oldMap.keys(), ...newMap.keys()]);
    const errors: string[] = [];
    const lensStockCache = new Map<string, any>();

    const getStock = async (coating: string) => {
      if (!lensStockCache.has(coating)) {
        lensStockCache.set(coating, await tx.warehouseLensStock.findFirst({ where: { coating } }));
      }
      return lensStockCache.get(coating);
    };

    const deltas: { stock: any; lensType: string; powerKey: string; delta: number }[] = [];
    for (const key of allKeys) {
      const [coating, lensType, powerKey] = key.split("|");
      const oldQty = oldMap.get(key) || 0;
      const newQty = newMap.get(key) || 0;
      const delta = oldQty - newQty;
      if (delta === 0) continue;
      const lensStock = await getStock(coating);
      if (!lensStock) {
        errors.push(`${coating}: lens stock not found`);
        continue;
      }
      const q = (lensStock.quantities as Record<string, Record<string, number>>) || {};
      const current = q[lensType]?.[powerKey] || 0;
      if (current + delta < 0) {
        errors.push(`${coating} ${powerKey}: only ${pairStr(current)} available`);
        continue;
      }
      deltas.push({ stock: lensStock, lensType, powerKey, delta });
    }

    if (errors.length > 0) throw new AppError(400, errors.join("; "));

    for (const { stock, lensType, powerKey, delta } of deltas) {
      const q = (stock.quantities as Record<string, Record<string, number>>) || {};
      if (!q[lensType]) q[lensType] = {};
      q[lensType][powerKey] = (q[lensType][powerKey] || 0) + delta;
      await tx.warehouseLensStock.update({ where: { id: stock.id }, data: { quantities: q } });
    }

    const mergedItems: {
      coating: string;
      lensType: string;
      powerKey: string;
      quantity: number;
      price: number;
      fogMark: string;
    }[] = [];
    const fogByKey = new Map<string, string>();
    for (const it of normalized) {
      const key = `${it.coating}|${it.lensType}|${it.powerKey}`;
      if (!fogByKey.has(key)) fogByKey.set(key, it.fogMark || "");
    }
    for (const it of normalized) {
      const key = `${it.coating}|${it.lensType}|${it.powerKey}`;
      if (newMap.get(key) === undefined) continue;
      const qty = newMap.get(key)!;
      const lensStock = await getStock(it.coating);
      const price = getPriceForPower(lensStock, it.powerKey);
      mergedItems.push({
        coating: it.coating,
        lensType: it.lensType,
        powerKey: it.powerKey,
        quantity: qty,
        price,
        fogMark: fogByKey.get(key) || "",
      });
      newMap.delete(key);
    }

    const totalQuantity = mergedItems.reduce((s, it) => s + it.quantity, 0);
    const totalPrice = mergedItems.reduce((s, it) => s + it.price * (it.quantity / 2), 0);

    await tx.withdrawalItem.deleteMany({ where: { withdrawalId: id } });
    if (mergedItems.length > 0) {
      await tx.withdrawalItem.createMany({
        data: mergedItems.map((it) => ({
          withdrawalId: id,
          coating: it.coating,
          lensType: it.lensType,
          powerKey: it.powerKey,
          quantity: it.quantity,
          price: it.price,
          fogMark: it.fogMark,
        })),
      });
    }
    const updated = await tx.withdrawal.update({
      where: { id },
      data: { totalQuantity, totalPrice },
      include: { items: true },
    });

    return withId(updated);
  });
}
