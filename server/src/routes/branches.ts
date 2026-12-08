import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import { createBranchSchema, updateBranchSchema } from "../validators/branch.validator";
import * as branchController from "../controllers/branchController";

const router = Router();

router.get("/active", asyncHandler(branchController.listActive));
router.get("/", authenticate, asyncHandler(branchController.listAll));
router.get("/:id", authenticate, asyncHandler(branchController.getById));
router.post(
  "/",
  authenticate,
  requireRole("owner"),
  validate(createBranchSchema, "body"),
  asyncHandler(branchController.create)
);
router.put(
  "/:id",
  authenticate,
  requireRole("owner"),
  validate(updateBranchSchema, "body"),
  asyncHandler(branchController.update)
);
router.delete("/:id", authenticate, requireRole("owner"), asyncHandler(branchController.remove));

export default router;
