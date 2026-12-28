import { Request, Response } from "express";
import * as dashboardService from "../services/dashboard.service";
import { sendSuccess } from "../utils/response";

import { shareBranchRead } from "../utils/branchRead";

const statsByBranch = shareBranchRead(dashboardService.getStats);

export async function getStats(_req: Request, res: Response) {
  const data = await statsByBranch(undefined);
  sendSuccess(res, data);
}
