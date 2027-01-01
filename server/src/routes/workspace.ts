import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { asyncHandler } from "../middleware/asyncHandler";
import {
  transactionSchema,
  createOptionSchema,
  editOptionSchema,
} from "../validators/workspace.validator";
import * as workspaceController from "../controllers/workspaceController";

const router = Router();

router.post(
  "/transaction",
  authenticate,
  validate(transactionSchema, "body"),
  asyncHandler(workspaceController.transaction)
);

router.get(
  "/catalog",
  authenticate,
  requireRole("owner", "staff"),
  asyncHandler(workspaceController.catalog)
);
router.post(
  "/options",
  authenticate,
  requireRole("owner", "staff"),
  validate(createOptionSchema),
  asyncHandler(workspaceController.addOption)
);
router.put(
  "/options",
  authenticate,
  requireRole("owner"),
  validate(editOptionSchema),
  asyncHandler(workspaceController.editOption)
);
router.get("/options", authenticate, asyncHandler(workspaceController.options));
router.get("/todos", authenticate, asyncHandler(workspaceController.listTodos));
router.post("/todos", authenticate, asyncHandler(workspaceController.createTodo));
router.patch("/todos/:id", authenticate, asyncHandler(workspaceController.toggleTodo));
router.delete("/todos/:id", authenticate, asyncHandler(workspaceController.deleteTodo));

export default router;
