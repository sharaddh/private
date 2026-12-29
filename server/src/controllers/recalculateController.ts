import { recordChange } from "../services/sync.service";
import { requireBranchId } from "../utils/scope";
import { invalidateEntities } from "../middleware/cache";
import { Request, Response } from "express";
import * as recalculateService from "../services/recalculate.service";
import { sendSuccess } from "../utils/response";

export async function recalculate(_req: Request, res: Response) {
  const data = await recalculateService.recalculateCustomerTotals();
  if (data.updated > 0)
    await Promise.all([
      invalidateEntities("customer"),
      recordChange(requireBranchId(), "customer", "", "upsert"),
    ]);
  sendSuccess(res, data, `Recalculated ${data.updated} of ${data.total} customers`);
}
