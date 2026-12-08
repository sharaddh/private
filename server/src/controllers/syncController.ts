import { Request, Response } from "express";
import * as syncService from "../services/sync.service";
import { sendSuccess } from "../utils/response";
import type { BranchRequest } from "../types";

export async function getChanges(req: Request, res: Response): Promise<void> {
  const branchId = (req as BranchRequest).branchId;
  const since = typeof req.query.since === "string" ? req.query.since : undefined;
  const limit = typeof req.query.limit === "string" ? Number(req.query.limit) : undefined;

  if (!branchId) {
    sendSuccess(res, { changes: [], cursor: since ?? "0", hasMore: false });
    return;
  }

  const page = await syncService.getChanges(branchId, since, limit);
  sendSuccess(res, page);
}
