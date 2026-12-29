import { shareWarehouseRead } from "../utils/branchRead";
import { Request, Response } from "express";
import * as warehouseAgg from "../services/warehouseAggregate.service";
import { sendSuccess } from "../utils/response";

const warehouseStats = shareWarehouseRead(warehouseAgg.getAllBranchStats);

export async function getStats(req: Request, res: Response) {
  const data = await warehouseStats(req.query.view === "summary");
  sendSuccess(res, data);
}

export async function listInventory(req: Request, res: Response) {
  const { search } = req.query;
  const data = await warehouseAgg.getAllBranchInventory({ search: search as string });
  sendSuccess(res, data);
}

export async function listLensStock(_req: Request, res: Response) {
  const data = await warehouseAgg.getAllBranchLensStock();
  sendSuccess(res, data);
}
