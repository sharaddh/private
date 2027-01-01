import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { asyncHandler } from "../middleware/asyncHandler";
import { z } from "zod";
import * as reportController from "../controllers/reportController";

const router = Router();
const gridQuery = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  search: z.string().trim().max(100).optional(),
  startDate: z.iso.date().optional(),
  endDate: z.iso.date().optional(),
});
router.get(
  "/rows/:kind",
  authenticate,
  requireRole("owner"),
  asyncHandler(async (req, res) => {
    const kind = req.params.kind;
    const parsed = gridQuery.safeParse(req.query);
    if (
      (kind !== "customers" && kind !== "pending") ||
      !parsed.success ||
      (parsed.data.startDate && parsed.data.endDate && parsed.data.startDate > parsed.data.endDate)
    ) {
      res.status(400).json({ success: false, message: "Invalid report filters" });
      return;
    }
    await reportController.rows(kind, parsed.data, res);
  })
);

router.get("/revenue", authenticate, requireRole("owner"), asyncHandler(reportController.revenue));
router.get("/monthly", authenticate, requireRole("owner"), asyncHandler(reportController.monthly));
router.get(
  "/customers",
  authenticate,
  requireRole("owner"),
  asyncHandler(reportController.customer)
);
router.get(
  "/inventory",
  authenticate,
  requireRole("owner"),
  asyncHandler(reportController.inventory)
);
router.get(
  "/deliveries",
  authenticate,
  requireRole("owner"),
  asyncHandler(reportController.delivery)
);

export default router;
