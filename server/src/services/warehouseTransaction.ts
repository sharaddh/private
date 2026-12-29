import { prisma, type Prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";

// Lens quantities share a JSON column. A competing update must re-read the
// committed document before applying its deltas. Only retry rolled-back work.
export async function warehouseTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await prisma.$transaction(work, { isolationLevel: "Serializable", timeout: 15000 });
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "P2034")) throw error;
      if (attempt >= 3) throw new AppError(409, "Stock changed. Refresh and try again.");
      await new Promise((resolve) => setTimeout(resolve, 15 * (attempt + 1) + Math.random() * 20));
    }
  }
}
