import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { cacheRoute } from "../middleware/cache";
import { asyncHandler } from "../middleware/asyncHandler";
import { createCustomerSchema, updateCustomerSchema } from "../validators/customer.validator";
import * as customerController from "../controllers/customerController";

const router = Router();

router.get(
  "/",
  authenticate,
  (req, res, next) => {
    if (req.query.search || req.query.phone) return next();
    return cacheRoute(60)(req, res, next);
  },
  asyncHandler(customerController.getAll)
);
router.post(
  "/",
  authenticate,
  validate(createCustomerSchema, "body"),
  asyncHandler(customerController.create)
);
router.get(
  "/suggestions",
  authenticate,
  cacheRoute(60),
  asyncHandler(customerController.getSuggestions)
);
router.get("/summary/:id", authenticate, asyncHandler(customerController.getSummary));
router.get("/:id", authenticate, asyncHandler(customerController.getById));
router.put(
  "/:id",
  authenticate,
  validate(updateCustomerSchema, "body"),
  asyncHandler(customerController.update)
);
router.delete("/:id", authenticate, requireRole("owner"), asyncHandler(customerController.remove));

export default router;
