import { Router } from "express";
import { authenticate } from "../middleware/auth";
import { asyncHandler } from "../middleware/asyncHandler";
import * as syncController from "../controllers/syncController";

const router = Router();

router.get("/", authenticate, asyncHandler(syncController.getChanges));

export default router;
