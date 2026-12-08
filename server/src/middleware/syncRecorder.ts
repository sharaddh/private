import { Response, NextFunction } from "express";
import { recordChange, type SyncOperation } from "../services/sync.service";
import type { BranchRequest } from "../types";

const WRITE_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const SKIP_PREFIXES = [
  "/api/auth",
  "/api/cache",
  "/api/sync",
  "/api/health",
  "/api/ready",
  "/api/recalculate",
];

const ENTITY_BY_SEGMENT: Record<string, string> = {
  customers: "customer",
  orders: "order",
  bills: "bill",
  payments: "payment",
  delivery: "delivery",
  inventory: "inventory",
  "lens-stock": "lensStock",
  visits: "visit",
  prescriptions: "prescription",
  settings: "settings",
  todos: "todo",
  "fog-marks": "fogMark",
  withdrawals: "withdrawal",
  warehouse: "warehouse",
  cart: "cart",
  communications: "communication",
  branches: "branch",
  cameras: "camera",
};

function pathSegments(url: string): string[] {
  return url.split("?")[0]!.split("/").filter(Boolean);
}

/**
 * Records a branch-scoped change row after a successful mutation so browsers
 * can incrementally invalidate/refetch exactly what changed. Fire-and-forget:
 * sync logging never blocks or fails the underlying request.
 */
export function syncRecorder(req: BranchRequest, res: Response, next: NextFunction): void {
  if (!WRITE_METHODS.has(req.method)) {
    next();
    return;
  }

  res.on("finish", () => {
    if (res.statusCode < 200 || res.statusCode >= 300) return;

    const branchId = req.branchId;
    if (!branchId) return;

    const [scope, segment, entityId] = pathSegments(req.originalUrl);
    if (scope !== "api" || !segment) return;
    if (SKIP_PREFIXES.some((prefix) => req.originalUrl.startsWith(prefix))) return;

    const entity = ENTITY_BY_SEGMENT[segment];
    if (!entity) return;

    const operation: SyncOperation = req.method === "DELETE" ? "delete" : "upsert";
    void recordChange(branchId, entity, entityId ?? "", operation);
  });

  next();
}
