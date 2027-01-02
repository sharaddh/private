import { Response, NextFunction } from "express";
import { getBranchMeta, getUserBranchAccess } from "../services/branchContext";
import { ctx, getCtx, type RequestContext } from "../utils/requestContext";
import { logger } from "../utils/logger";
import type { BranchRequest } from "../types";

export type { BranchRequest } from "../types";

export async function branchScope(
  req: BranchRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const headerBranchId = (req.headers["x-branch-id"] as string) || (req.query._branch as string);
  const role = req.user?.role;

  if (req.user && role !== "owner" && role !== "staff") {
    res.status(403).json({ success: false, message: "Forbidden" });
    return;
  }

  let allowedBranchIds: string[] = [];
  let primaryBranchId: string | null = null;

  if (req.user) {
    try {
      const access = res.locals?.branchAccess ?? (await getUserBranchAccess(req.user.sub));
      allowedBranchIds = access?.allowedBranchIds ?? [];
      primaryBranchId = access?.primaryBranchId ?? null;
    } catch (err) {
      logger.error("Branch scope user lookup failed", { error: (err as Error).message });
      res.status(403).json({ success: false, message: "Forbidden" });
      return;
    }
  }

  const fallbackBranchId =
    primaryBranchId && allowedBranchIds.includes(primaryBranchId)
      ? primaryBranchId
      : allowedBranchIds[0];
  const branchId = headerBranchId || (req.user ? fallbackBranchId : undefined);

  if (!branchId) {
    next();
    return;
  }

  try {
    const branch = await getBranchMeta(branchId);
    if (branch && branch.isActive) {
      if (!req.user) {
        next();
        return;
      }
      if (!allowedBranchIds.includes(branch.id)) {
        res.status(403).json({ success: false, message: "Forbidden" });
        return;
      }

      req.branchId = branch.id;
      req.branchDb = branch.dbName;
      req.branchName = branch.name;

      const requestCtx: RequestContext = {
        ...getCtx(),
        branchId: req.branchId,
        branchName: req.branchName,
      };

      ctx.run(requestCtx, () => next());
      return;
    }
  } catch (err) {
    logger.error("Branch scope lookup failed", { error: (err as Error).message });
  }
  next();
}
