import { Router } from "express";
import { authenticate, requireRole } from "../middleware/auth";
import { asyncHandler } from "../middleware/asyncHandler";
import * as cameraController from "../controllers/cameraController";

const router = Router();

// Camera management is an owner-only feature (see client Layout: staff: false).
// Camera rows include plaintext stream credentials, so restrict the whole router.
router.use(authenticate, requireRole("owner"));

router.get("/", asyncHandler(cameraController.list));
router.get("/:id", asyncHandler(cameraController.get));
router.get("/:id/status", asyncHandler(cameraController.status));
router.post("/", asyncHandler(cameraController.create));
router.patch("/:id", asyncHandler(cameraController.update));
router.delete("/:id", asyncHandler(cameraController.remove));

export default router;
