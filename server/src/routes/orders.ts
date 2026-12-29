import { Router } from "express";
import { collectOrderPayment } from "../services/order.service";
import { Customer } from "../models/customer";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { audit } from "../middleware/audit";
import { asyncHandler } from "../middleware/asyncHandler";
import { AppError } from "../middleware/errorHandler";
import { invalidateCache, invalidateEntities } from "../middleware/cache";
import {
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
  asyncHandler(async (req, res) => {
    const customer = await Customer.findUnique({ where: { id: req.body.customerId } });
    if (!customer) throw new AppError(404, "Customer not found");
    await orderController.create(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.get("/:id", authenticate, asyncHandler(orderController.getById));

router.put(
  "/:id",
  authenticate,
  audit,
  validate(updateOrderSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.update(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/classify",
  authenticate,
  validate(classifyOrderSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.setClassification(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/classify-eye",
  authenticate,
  validate(classifyEyeSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.setEyeClassification(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/review",
  authenticate,
  asyncHandler(async (req, res) => {
    await orderController.setReviewed(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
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
router.delete(
  "/:id",
  authenticate,
  audit,
  asyncHandler(async (req, res) => {
    await orderController.remove(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

export default router;
