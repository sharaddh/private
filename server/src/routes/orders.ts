import { Router } from "express";
import { collectOrderPayment } from "../services/order.service";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { audit } from "../middleware/audit";
import { asyncHandler } from "../middleware/asyncHandler";
import { invalidateEntities } from "../middleware/cache";
import {
  stepBackSchema,
  createOrderSchema,
  updateOrderSchema,
  statusUpdateSchema,
  classifyOrderSchema,
  classifyEyeSchema,
  collectPaymentSchema,
} from "../validators/order.validator";
import * as orderController from "../controllers/orderController";

const router = Router();

// These reads determine which stage actions are available. Never serve stale stages.
router.get("/", authenticate, asyncHandler(orderController.list));

router.get("/status-counts", authenticate, asyncHandler(orderController.statusCounts));

router.post(
  "/",
  authenticate,
  audit,
  validate(createOrderSchema, "body"),
  asyncHandler(orderController.create)
);

router.get("/:id", authenticate, asyncHandler(orderController.getById));

router.put(
  "/:id",
  authenticate,
  audit,
  validate(updateOrderSchema, "body"),
  asyncHandler(orderController.update)
);

router.patch(
  "/:id/classify",
  authenticate,
  validate(classifyOrderSchema, "body"),
  asyncHandler(orderController.setClassification)
);

router.patch(
  "/:id/classify-eye",
  authenticate,
  validate(classifyEyeSchema, "body"),
  asyncHandler(orderController.setEyeClassification)
);

router.patch("/:id/review", authenticate, asyncHandler(orderController.setReviewed));

router.patch(
  "/:id/step-back",
  authenticate,
  requireRole("owner"),
  audit,
  validate(stepBackSchema, "body"),
  asyncHandler(orderController.stepBack)
);
router.patch(
  "/:id/status",
  authenticate,
  validate(statusUpdateSchema, "body"),
  asyncHandler(orderController.updateStatus)
);

router.patch(
  "/:id/collect-payment",
  authenticate,
  validate(collectPaymentSchema, "body"),
  asyncHandler(async (req, res) => {
    const data = await collectOrderPayment(req.params.id, req.body);
    await invalidateEntities("order", "payment", "customer");
    res.json({ success: true, data });
  })
);
router.delete("/:id", authenticate, audit, asyncHandler(orderController.remove));

export default router;
