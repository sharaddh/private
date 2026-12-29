import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { audit } from "../middleware/audit";
import { asyncHandler } from "../middleware/asyncHandler";
import {
  createBillSchema,
  updateBillSchema,
  collectPaymentSchema,
} from "../validators/bill.validator";
import * as billController from "../controllers/billController";

const router = Router();

router.get("/", authenticate, asyncHandler(billController.list));

router.post(
  "/",
  authenticate,
  audit,
  validate(createBillSchema, "body"),
  asyncHandler(billController.create)
);

router.get("/:id", authenticate, asyncHandler(billController.getById));

router.post(
  "/:id/collect-payment",
  authenticate,
  audit,
  validate(collectPaymentSchema, "body"),
  asyncHandler(billController.collectPayment)
);

router.put(
  "/:id",
  authenticate,
  audit,
  validate(updateBillSchema, "body"),
  asyncHandler(billController.update)
);

router.delete("/:id", authenticate, audit, asyncHandler(billController.remove));

export default router;
