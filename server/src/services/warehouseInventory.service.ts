import { Prisma, prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { boundedListArgs, type ListPageParams } from "./listBounds";

const Inventory = prisma.warehouseInventory;

interface InventoryData {
  sku?: string;
  category?: string;
  inventoryType?: string;
  brand?: string;
  model?: string;
  color?: string;
  size?: string;
  gender?: string;
  supplier?: string;
  quantity?: number;
  location?: string;
  purchasePrice?: number;
  sellingPrice?: number;
  description?: string;
}

const UPDATE_WHITELIST = [
  "sku",
  "category",
  "inventoryType",
  "brand",
  "model",
  "color",
  "size",
  "gender",
  "supplier",
  "quantity",
  "location",
  "purchasePrice",
  "sellingPrice",
  "description",
] as const;

function toMongoDoc(row: any) {
  if (!row) return row;
  const { id, ...rest } = row;
  return { ...rest, _id: id };
}

function isNotFound(err: unknown) {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2025";
}

export async function getStats() {
  const [totals, recentItems] = await Promise.all([
    prisma.$queryRaw<
      { totalItems: number; lowStock: number; warehouseItems: number; totalValue: number }[]
    >`
 SELECT COUNT(*)::int AS "totalItems",COUNT(*) FILTER(WHERE quantity<=5)::int AS "lowStock",
 COUNT(*) FILTER(WHERE location='warehouse')::int AS "warehouseItems",
 COALESCE(SUM(quantity*"sellingPrice"),0)::float8 AS "totalValue" FROM warehouse_inventory`,
    Inventory.findMany({ orderBy: { createdAt: "desc" }, take: 5 }),
  ]);
  return { ...totals[0], recentItems: recentItems.map(toMongoDoc) };
}

export async function listInventory(query?: { search?: string } & ListPageParams) {
  const where: Prisma.WarehouseInventoryWhereInput = {};
  const s = query?.search?.trim();
  if (s) {
    where.OR = [
      { sku: { contains: s, mode: "insensitive" } },
      { brand: { contains: s, mode: "insensitive" } },
      { model: { contains: s, mode: "insensitive" } },
      { category: { contains: s, mode: "insensitive" } },
      { supplier: { contains: s, mode: "insensitive" } },
    ];
  }
  const { take, skip } = boundedListArgs(query ?? {}, 200);
  const items = await Inventory.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take,
    skip,
  });
  return items.map(toMongoDoc);
}

export async function getInventoryById(id: string) {
  const item = await Inventory.findUnique({ where: { id } });
  if (!item) throw new AppError(404, "Inventory item not found");
  return toMongoDoc(item);
}

export async function getInventoryBySku(code: string) {
  const item = await Inventory.findUnique({ where: { sku: code } });
  if (!item) throw new AppError(404, "Inventory item not found");
  return toMongoDoc(item);
}

export async function getQrImage(id: string) {
  const item = await Inventory.findUnique({ where: { id }, select: { sku: true } });
  if (!item) throw new AppError(404, "Inventory item not found");
  return { sku: item.sku };
}

export async function createInventory(data: InventoryData) {
  const item = await Inventory.create({
    data: data as Prisma.WarehouseInventoryCreateInput,
  });
  return toMongoDoc(item);
}

export async function adjustStock(id: string, quantity: number) {
  const amount = Math.trunc(Number(quantity));
  if (!Number.isFinite(amount) || amount === 0) {
    const item = await Inventory.findUnique({ where: { id } });
    if (!item) throw new AppError(404, "Inventory item not found");
    return toMongoDoc(item);
  }

  // Conditional UPDATE keeps the warehouse quantity from going negative even
  // when two adjustments race (the DB re-checks `quantity >= -amount`).
  const result =
    amount < 0
      ? await Inventory.updateMany({
          where: { id, quantity: { gte: -amount } },
          data: { quantity: { increment: amount } },
        })
      : await Inventory.updateMany({
          where: { id },
          data: { quantity: { increment: amount } },
        });

  if (result.count === 0) {
    const item = await Inventory.findUnique({ where: { id } });
    if (!item) throw new AppError(404, "Inventory item not found");
    throw new AppError(400, "Stock cannot go below zero");
  }

  const updated = await Inventory.findUnique({ where: { id } });
  if (!updated) throw new AppError(404, "Inventory item not found");
  return toMongoDoc(updated);
}

export async function updateInventory(id: string, updates: Record<string, unknown>) {
  const filtered: Record<string, unknown> = {};
  for (const key of UPDATE_WHITELIST) {
    if (key in updates) {
      filtered[key] = updates[key];
    }
  }
  try {
    const item = await Inventory.update({
      where: { id },
      data: filtered as Prisma.WarehouseInventoryUpdateInput,
    });
    return toMongoDoc(item);
  } catch (err) {
    if (isNotFound(err)) throw new AppError(404, "Inventory item not found");
    throw err;
  }
}

export async function deleteInventory(id: string) {
  try {
    const item = await prisma.$transaction(async (tx) => {
      // Children first (restrict FK on warehouse_inventory_movement_history).
      await tx.warehouseInventoryMovementHistory.deleteMany({ where: { inventoryId: id } });
      return tx.warehouseInventory.delete({ where: { id } });
    });
    return toMongoDoc(item);
  } catch (err) {
    if (isNotFound(err)) throw new AppError(404, "Inventory item not found");
    throw err;
  }
}
