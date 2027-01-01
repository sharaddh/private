import { Request, Response } from "express";
import * as dashboardService from "../services/dashboard.service";
import { sendSuccess } from "../utils/response";

import { shareBranchRead } from "../utils/branchRead";

const statsByBranch = shareBranchRead(dashboardService.getStats);

export async function getStats(req: Request, res: Response) {
  const data = await statsByBranch(
    req.query.view === "desk" ? "desk" : req.query.view === "summary"
  );
  sendSuccess(res, data);
}
