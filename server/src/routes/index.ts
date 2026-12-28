import { REDIS_REQUIRED, REDIS_URL } from "../config";
import { Router } from "express";
import { authenticate, optionalAuth } from "../middleware/auth";
import { asyncHandler } from "../middleware/asyncHandler";
import { branchScope } from "../middleware/branch";
import { AppError } from "../middleware/errorHandler";
import type { BranchRequest } from "../types";
import { syncRecorder } from "../middleware/syncRecorder";
import { isConnected as redisConnected } from "../services/cache";
import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import { getStatus } from "../whatsapp/settings";
import customers from "./customers";
import auth from "./auth";
import orders from "./orders";
import bills from "./bills";
import payments from "./payments";
import delivery from "./delivery";
import inventory from "./inventory";
import inventoryV2 from "./inventoryV2";
import lensStock from "./lensStock";
import visits from "./visits";
import prescriptions from "./prescriptions";
import dashboard from "./dashboard";
import reports from "./reports";
import settings from "./settings";
import workspace from "./workspace";
import communications from "./communications";
import todos from "./todos";
import cacheAdmin from "./cache-admin";
import branches from "./branches";
import cameras from "./cameras";
import recalculate from "./recalculate";
import warehouse from "./warehouse";
import cart from "./cart";
import fogMarks from "./fogMarks";
import withdrawals from "./inventoryWithdrawal";
import sync from "./sync";

const router = Router();

router.get("/health", (_req, res) => {
  const commit = process.env.RENDER_GIT_COMMIT;
  res.json({
    success: true,
    status: "ok",
    revision: commit && /^[a-f0-9]{40}$/i.test(commit) ? commit.slice(0, 8) : undefined,
    timestamp: new Date().toISOString(),
  });
});

router.get("/ready", async (_req, res) => {
  let dbReady = false;
  try {
    await prisma.$queryRaw`SELECT 1 FROM sync_changes, bill_number_counters LIMIT 0`;
    dbReady = true;
  } catch (err) {
    logger.error("Postgres readiness check failed", { error: (err as Error).message });
  }
  const redis = redisConnected();
  const ready = dbReady && (!REDIS_REQUIRED || redis);
  if (ready) {
    res.status(200).json({
      success: true,
      status: "ready",
      db: "connected",
      redis: redis ? "connected" : REDIS_URL ? "disconnected" : "disabled",
      timestamp: new Date().toISOString(),
    });
  } else {
    res.status(503).json({
      success: false,
      status: "not_ready",
      db: dbReady ? "connected" : "unavailable",
      redis: redis ? "connected" : REDIS_URL ? "disconnected" : "disabled",
      timestamp: new Date().toISOString(),
    });
  }
});

router.use(optionalAuth);
router.use(syncRecorder);

router.use("/branches", branches);
router.use("/auth", auth);
router.use("/warehouse", warehouse);
router.use("/cart", cart);
router.use("/fog-marks", fogMarks);
router.use("/customers", branchScope, customers);
router.use("/orders", branchScope, orders);
router.use("/todos", branchScope, todos);
router.use("/bills", branchScope, bills);
router.use("/payments", branchScope, payments);
router.use("/delivery", branchScope, delivery);
router.use("/inventory", branchScope, inventoryV2);
router.use("/inventory", branchScope, inventory);
router.use("/withdrawals", branchScope, withdrawals);
router.use("/lens-stock", branchScope, lensStock);
router.use("/visits", branchScope, visits);
router.use("/prescriptions", branchScope, prescriptions);
router.use("/dashboard", branchScope, dashboard);
router.use("/reports", branchScope, reports);
router.use("/settings", branchScope, settings);
router.use("/workspace", branchScope, workspace);
router.use("/communications", branchScope, communications);
// Legacy alias used by Pickup / Announcement screens; backed by shared Meta status.
router.get(
  "/whatsapp/status",
  authenticate,
  branchScope,
  asyncHandler(async (req, res) => {
    const branchId = (req as BranchRequest).branchId;
    if (!branchId) throw new AppError(400, "Branch context is required");
    const status = await getStatus(branchId);
    res.json({
      success: true,
      data: {
        status: status.effectiveSendEnabled ? "connected" : "disconnected",
        effectiveSendEnabled: status.effectiveSendEnabled,
        provider: status.provider,
        queue: status.queue,
      },
    });
  })
);
router.use("/cache", cacheAdmin);
router.use("/sync", branchScope, sync);
router.use("/cameras", cameras);
router.use("/recalculate", recalculate);

export default router;
