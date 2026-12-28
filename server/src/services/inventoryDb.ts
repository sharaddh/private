import { prisma, type Prisma } from "../db/prisma";
import { scoped } from "../utils/scope";

// Bind each delegate to both the active transaction and the request branch.
export function inventoryDb(client: Prisma.TransactionClient = prisma) {
  return {
    brand: scoped(client.brand),
    inventoryProduct: scoped(client.inventoryProduct),
    inventoryVariant: scoped(client.inventoryVariant),
    inventoryLot: scoped(client.inventoryLot),
    inventoryMovement: scoped(client.inventoryMovement),
    inventoryWithdrawalV2: scoped(client.inventoryWithdrawalV2),
    rack: scoped(client.rack),
  };
}

export type InventoryDb = ReturnType<typeof inventoryDb>;
export function stockTransaction<T>(work: (db: InventoryDb) => Promise<T>) {
  return prisma.$transaction((tx) => work(inventoryDb(tx)), { timeout: 30000 });
}
