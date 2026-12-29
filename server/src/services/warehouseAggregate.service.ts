import { Prisma, prisma } from "../db/prisma";
import { logger } from "../utils/logger";

type AnyAgg = { branchId: string; branchName: string; branchCode: string; [k: string]: any };

interface BranchInfo {
  id: string;
  name: string;
  code: string;
}

function toMongoDoc(row: any) {
  if (!row) return row;
  const { id, ...rest } = row;
  return { ...rest, _id: id };
}

function withBranch(row: Record<string, any>, branch: BranchInfo, branchId = branch.id): AnyAgg {
  return {
    ...toMongoDoc(row),
    branchId,
    branchName: branch.name,
    branchCode: branch.code,
  };
}

const WAREHOUSE_BRANCH: BranchInfo = { id: "main", name: "Warehouse", code: "WH" };

function inventorySearchWhere(query?: { search?: string }): Prisma.InventoryWhereInput {
  const s = query?.search?.trim();
  if (!s) return {};
  return {
    OR: [
      { sku: { contains: s, mode: "insensitive" } },
      { brand: { contains: s, mode: "insensitive" } },
      { model: { contains: s, mode: "insensitive" } },
      { category: { contains: s, mode: "insensitive" } },
      { supplier: { contains: s, mode: "insensitive" } },
    ],
  };
}

async function getActiveBranches(): Promise<BranchInfo[]> {
  return prisma.branch.findMany({
    where: { isActive: true },
    select: { id: true, name: true, code: true },
  });
}

export async function getAllBranchInventory(query?: { search?: string }) {
  const branches = await getActiveBranches();
  const allItems: AnyAgg[] = [];

  await Promise.all(
    branches.map(async (branch) => {
      try {
        const items = await prisma.inventory.findMany({
          where: { ...inventorySearchWhere(query), branchId: branch.id },
          orderBy: { createdAt: "desc" },
          take: 500,
        });
        for (const item of items) {
          allItems.push(withBranch(item, branch));
        }
      } catch (err) {
        logger.error(`Failed to fetch inventory from branch ${branch.name}`, {
          error: (err as Error).message,
        });
      }
    })
  );

  try {
    const items = await prisma.warehouseInventory.findMany({
      where: inventorySearchWhere(query) as Prisma.WarehouseInventoryWhereInput,
      orderBy: { createdAt: "desc" },
      take: 500,
    });
    for (const item of items) {
      allItems.push(withBranch(item, WAREHOUSE_BRANCH, "main"));
    }
  } catch (err) {
    logger.error("Failed to fetch inventory from main DB", { error: (err as Error).message });
  }

  allItems.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return allItems;
}

type WarehouseTotals = {
  totalItems: number;
  lowStock: number;
  warehouseItems: number;
  totalValue: number;
  totalLensCoatings: number;
  totalLensStock: number;
  totalUsers: number;
  totalWithdrawals: number;
  totalWithdrawnItems: number;
};

// The warehouse covers active branches plus its own tables. Aggregate in PostgreSQL
// so neither the connection count nor the response size scales with the catalogue.
function readWarehouseTotals() {
  return prisma.$queryRaw<WarehouseTotals[]>`
 WITH active AS (SELECT _id FROM branches WHERE "isActive"),
 stock AS (
  SELECT quantity,"sellingPrice",location FROM inventory WHERE "branchId" IN (SELECT _id FROM active)
  UNION ALL SELECT quantity,"sellingPrice",location FROM warehouse_inventory
 ), lenses AS (
  SELECT quantities FROM lens_stock WHERE "branchId" IN (SELECT _id FROM active)
  UNION ALL SELECT quantities FROM warehouse_lens_stock
 ), inventory_totals AS (
  SELECT COUNT(*)::int AS "totalItems",COUNT(*) FILTER(WHERE quantity<=5)::int AS "lowStock",
   COUNT(*) FILTER(WHERE location='warehouse')::int AS "warehouseItems",
   COALESCE(SUM(quantity*"sellingPrice"),0)::float8 AS "totalValue" FROM stock
 ), withdrawals_totals AS (
  SELECT COUNT(*)::int AS "totalWithdrawals",COALESCE(SUM("totalQuantity"),0)::float8 AS "totalWithdrawnItems" FROM withdrawals
 )
 SELECT inventory_totals.*,withdrawals_totals.*,
   (SELECT COUNT(*)::int FROM users) AS "totalUsers",
   (SELECT COUNT(*)::int FROM lenses) AS "totalLensCoatings",
   (SELECT COALESCE(SUM(CASE WHEN jsonb_typeof(power.value)='number' THEN power.value::float8 END),0)
    FROM lenses l
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(l.quantities)='object' THEN l.quantities ELSE '{}'::jsonb END) lens
    CROSS JOIN LATERAL jsonb_each(CASE WHEN jsonb_typeof(lens.value)='object' THEN lens.value ELSE '{}'::jsonb END) power
   ) AS "totalLensStock"
 FROM inventory_totals CROSS JOIN withdrawals_totals`;
}

async function inventoryPreview(low: boolean) {
  const take = low ? 10 : 5;
  const where = low ? { quantity: { gt: 0, lte: 5 } } : {};
  const orderBy = low
    ? [{ quantity: "asc" as const }, { id: "asc" as const }]
    : [{ createdAt: "desc" as const }, { id: "asc" as const }];
  const [branchRows, mainRows] = await Promise.all([
    prisma.inventory.findMany({
      where: { ...where, branch: { isActive: true } },
      orderBy,
      take,
      include: { branch: { select: { id: true, name: true, code: true } } },
    }),
    prisma.warehouseInventory.findMany({ where, orderBy, take }),
  ]);
  return [
    ...branchRows.map(({ branch, ...item }) => withBranch(item, branch)),
    ...mainRows.map((item) => withBranch(item, WAREHOUSE_BRANCH)),
  ]
    .sort((a, b) => (low ? a.quantity - b.quantity : b.createdAt.getTime() - a.createdAt.getTime()))
    .slice(0, take);
}

// Keep the phone dashboard bounded even when a withdrawal contains hundreds of lines.
function withdrawalPreviews() {
  return prisma.$queryRaw<
    {
      id: string;
      username: string;
      totalQuantity: number;
      totalPrice: number;
      paid: boolean;
      withdrawnAt: Date;
      itemCount: number;
      items: { coating: string; lensType: string; powerKey: string; quantity: number }[];
    }[]
  >`
    SELECT w._id AS id,w.username,w."totalQuantity",w."totalPrice",w.paid,w."withdrawnAt",
      (SELECT count(*)::int FROM withdrawal_items WHERE "withdrawalId"=w._id) AS "itemCount",
      COALESCE((SELECT json_agg(line) FROM (
        SELECT coating,"lensType","powerKey",quantity FROM withdrawal_items
        WHERE "withdrawalId"=w._id ORDER BY _id LIMIT 4
      ) line),'[]') AS items
    FROM withdrawals w ORDER BY w."withdrawnAt" DESC,w._id DESC LIMIT 10`;
}

export async function getAllBranchStats(summary = false) {
  const [totals, withdrawals, recentItems, lowStockItems] = await Promise.all([
    readWarehouseTotals(),
    summary
      ? withdrawalPreviews()
      : prisma.withdrawal.findMany({
          orderBy: { withdrawnAt: "desc" },
          take: 10,
          include: { items: true },
        }),
    summary ? undefined : inventoryPreview(false),
    summary ? undefined : inventoryPreview(true),
  ]);
  return {
    ...totals[0],
    recentItems,
    lowStockItems,
    recentWithdrawals: withdrawals.map(toMongoDoc),
  };
}

export async function getAllBranchLensStock() {
  const branches = await getActiveBranches();
  const allItems: AnyAgg[] = [];

  await Promise.all(
    branches.map(async (branch) => {
      try {
        const items = await prisma.lensStock.findMany({
          where: { branchId: branch.id },
          orderBy: { coating: "asc" },
          take: 500,
        });
        for (const item of items) {
          allItems.push(withBranch(item, branch));
        }
      } catch (err) {
        logger.error(`Failed to fetch lens stock from branch ${branch.name}`, {
          error: (err as Error).message,
        });
      }
    })
  );

  try {
    const items = await prisma.warehouseLensStock.findMany({
      orderBy: { coating: "asc" },
      take: 500,
    });
    for (const item of items) {
      allItems.push(withBranch(item, WAREHOUSE_BRANCH, "main"));
    }
  } catch (err) {
    logger.error("Failed to fetch lens stock from main DB", { error: (err as Error).message });
  }

  allItems.sort((a, b) => a.coating.localeCompare(b.coating));
  return allItems;
}
