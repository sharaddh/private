import { InventoryWithdrawal } from "../models/inventoryWithdrawal";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { requireBranchId } from "../utils/scope";
import { paginateFind, PaginationOptions } from "../utils/pagination";

export interface WithdrawalItemInput {
  sku: string;
  qty: number;
  price?: number;
}

export interface CreateWithdrawalInput {
  items: WithdrawalItemInput[];
  note?: string;
  by?: string;
}

export async function createInventoryWithdrawal(input: CreateWithdrawalInput) {
  const map = new Map<string, { sku: string; qty: number; price: number }>();
  for (const raw of input.items || []) {
    const sku = String(raw.sku || "").trim();
    if (!sku) throw new AppError(400, "Each item must have a SKU");
    const qty = Math.floor(Number(raw.qty));
    if (!Number.isFinite(qty) || qty < 1) {
      throw new AppError(400, `Quantity for "${sku}" must be at least 1`);
    }
    const price = Math.max(Number(raw.price) || 0, 0);
    const existing = map.get(sku);
    if (existing) {
      existing.qty += qty;
      existing.price = Math.max(existing.price, price);
    } else {
      map.set(sku, { sku, qty, price });
    }
  }

  const items = [...map.values()];
  if (items.length === 0) throw new AppError(400, "No items to withdraw");

  const by = input.by || "";
  const note = input.note || "";
  const at = new Date();

  const branchId = requireBranchId();
  // Lock SKUs in a common order so overlapping carts do not deadlock.
  const skus = [...map.keys()].sort();
  return prisma.$transaction(
    async (tx) => {
      const movements = [];
      const lines = [];
      for (const sku of skus) {
        const { qty, price } = map.get(sku)!;
        const [row] = await tx.inventory.updateManyAndReturn({
          where: { branchId, sku, quantity: { gte: qty } },
          data: { quantity: { decrement: qty } },
          select: { id: true, brand: true, model: true, color: true, category: true },
        });
        if (!row) {
          const current = await tx.inventory.findUnique({
            where: { branchId_sku: { branchId, sku } },
            select: { quantity: true },
          });
          if (!current) throw new AppError(404, `Inventory item "${sku}" not found`);
          throw new AppError(
            400,
            `Insufficient stock for "${sku}". Available: ${current.quantity}, required: ${qty}`
          );
        }
        movements.push({ inventoryId: row.id, qty: -qty, type: "withdraw", note, by, at });
        lines.push({
          sku,
          qty,
          price,
          brand: row.brand || "",
          model: row.model || "",
          color: row.color || "",
          category: row.category || "",
        });
      }
      await tx.inventoryMovementHistory.createMany({ data: movements });
      return tx.inventoryWithdrawal.create({
        data: {
          branchId,
          note,
          by,
          totalQty: items.reduce((sum, item) => sum + item.qty, 0),
          totalPrice: items.reduce((sum, item) => sum + item.qty * item.price, 0),
          items: { createMany: { data: lines } },
        },
        include: { items: true },
      });
    },
    { timeout: 30000 }
  );
}

export async function listInventoryWithdrawals(options: PaginationOptions = {}) {
  return paginateFind(
    (args) => InventoryWithdrawal.findMany({ ...args, include: { items: true } }),
    (where) => InventoryWithdrawal.count({ where }),
    { page: options.page, limit: options.limit },
    { orderBy: { createdAt: "desc" } }
  );
}

export async function getInventoryWithdrawalById(id: string) {
  const doc = await InventoryWithdrawal.findUnique({
    where: { id },
    include: { items: true },
  });
  if (!doc) throw new AppError(404, "Withdrawal not found");
  return doc;
}
