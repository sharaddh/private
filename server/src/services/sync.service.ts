import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";

export type SyncOperation = "upsert" | "delete";

export interface SyncChangeDto {
  id: string;
  entity: string;
  entityId: string;
  operation: SyncOperation;
  timestamp: string;
}

export interface SyncPage {
  changes: SyncChangeDto[];
  cursor: string;
  hasMore: boolean;
}

const DEFAULT_LIMIT = 500;
const MAX_LIMIT = 1000;
const RETENTION_DAYS = 30;

function parseCursor(since: string | undefined): bigint | null {
  if (!since) return null;
  if (!/^\d+$/.test(since)) return null;
  try {
    return BigInt(since);
  } catch {
    return null;
  }
}

function clampLimit(value: number | undefined): number {
  if (!value || Number.isNaN(value)) return DEFAULT_LIMIT;
  return Math.min(Math.max(Math.trunc(value), 1), MAX_LIMIT);
}

export async function recordChange(
  branchId: string,
  entity: string,
  entityId: string,
  operation: SyncOperation
): Promise<void> {
  try {
    await prisma.syncChange.create({
      data: { branchId, entity, entityId, operation },
    });
  } catch (err) {
    logger.warn("sync.change.record_failed", { error: (err as Error).message, entity });
  }
}

async function currentCursor(branchId: string): Promise<string> {
  const latest = await prisma.syncChange.findFirst({
    where: { branchId },
    orderBy: { id: "desc" },
    select: { id: true },
  });
  return latest ? latest.id.toString() : "0";
}

/**
 * Returns changes strictly after the caller's cursor. A missing cursor is
 * treated as a baseline handshake: no changes are returned, only the current
 * head so a fresh client starts from "now" instead of replaying history.
 */
export async function getChanges(
  branchId: string,
  since: string | undefined,
  limit?: number
): Promise<SyncPage> {
  const cursor = parseCursor(since);
  if (cursor === null) {
    return { changes: [], cursor: await currentCursor(branchId), hasMore: false };
  }

  const take = clampLimit(limit);
  const rows = await prisma.syncChange.findMany({
    where: { branchId, id: { gt: cursor } },
    orderBy: { id: "asc" },
    take,
    select: { id: true, entity: true, entityId: true, operation: true, createdAt: true },
  });

  const changes: SyncChangeDto[] = rows.map((row) => ({
    id: row.id.toString(),
    entity: row.entity,
    entityId: row.entityId,
    operation: row.operation === "delete" ? "delete" : "upsert",
    timestamp: row.createdAt.toISOString(),
  }));

  const nextCursor = changes.length > 0 ? changes[changes.length - 1]!.id : cursor.toString();
  return { changes, cursor: nextCursor, hasMore: rows.length === take };
}

export async function pruneSyncChanges(retentionDays = RETENTION_DAYS): Promise<number> {
  const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
  return prisma.syncChange
    .deleteMany({ where: { createdAt: { lt: cutoff } } })
    .then((r) => r.count);
}

// Run once per deployment process (cluster primary only). Repeated deletes
// across replicas are safe because each query rechecks the cutoff.
export function startSyncPruning(retentionDays: number): () => void {
  let running = false;
  async function sweep() {
    if (running) return;
    running = true;
    try {
      const deleted = await pruneSyncChanges(retentionDays);
      logger.info("sync.prune.completed", { retentionDays, deleted });
    } catch {
      logger.error("sync.prune.failed", { retentionDays });
    } finally {
      running = false;
    }
  }
  const timer = setInterval(sweep, 24 * 60 * 60 * 1000);
  timer.unref();
  void sweep();
  return () => clearInterval(timer);
}
