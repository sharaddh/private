import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { audit } from "../middleware/audit";
import { asyncHandler } from "../middleware/asyncHandler";
import { invalidateEntities } from "../middleware/cache";
import { createPaymentSchema, updatePaymentSchema } from "../validators/payment.validator";
import * as paymentController from "../controllers/paymentController";

const router = Router();

router.get("/", authenticate, asyncHandler(paymentController.list));

router.post(
  "/",
  authenticate,
  audit,
  validate(createPaymentSchema, "body"),
  asyncHandler(async (req, res) => {
    await paymentController.create(req, res);
    await invalidateEntities("customer", "payment");
  })
);

router.put(
  "/:id",
  authenticate,
  audit,
  validate(updatePaymentSchema, "body"),
  asyncHandler(async (req, res) => {
    await paymentController.update(req, res);
    await invalidateEntities("customer", "payment");
  })
);

router.delete(
  "/:id",
  authenticate,
  audit,
  asyncHandler(async (req, res) => {
    await paymentController.remove(req, res);
    await invalidateEntities("customer", "payment");
  })
);

export default router;
