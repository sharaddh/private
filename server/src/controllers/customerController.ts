import { shareBranchRead } from "../utils/branchRead";
import { invalidateEntities } from "../middleware/cache";
import type { AuthRequest } from "../types";
import { Request, Response } from "express";
import * as customerService from "../services/customer.service";
import { sendSuccess, sendCreated } from "../utils/response";

const suggestionsByBranch = shareBranchRead(customerService.getCustomerSuggestions);

export async function getAll(req: Request, res: Response) {
  const { phone, search, isAyushman, page, limit, cursor, startDate, endDate } = req.query;
  const data = await customerService.listCustomers({
    phone: phone as string,
    hasBalance: req.query.hasBalance === "true",
    noVisits: req.query.noVisits === "true",
    search: search as string,
    isAyushman: isAyushman === undefined ? undefined : isAyushman === "true",
    page: page as string,
    limit: limit as string,
    cursor: cursor as string,
    startDate: startDate as string,
    endDate: endDate as string,
  });
  sendSuccess(res, data);
}

export async function getSuggestions(_req: Request, res: Response) {
  const data = await suggestionsByBranch(undefined);
  sendSuccess(res, data);
}

export async function getById(req: Request, res: Response) {
  const data = await customerService.getCustomerById(req.params.id);
  sendSuccess(res, data);
}

export async function create(req: AuthRequest, res: Response) {
  const data = await customerService.createCustomer(req.body, req.user);
  await invalidateEntities("customer");
  sendCreated(res, data);
}

export async function update(req: Request, res: Response) {
  const data = await customerService.updateCustomer(req.params.id, req.body);
  await invalidateEntities("customer");
  sendSuccess(res, data);
}

export async function remove(req: Request, res: Response) {
  await customerService.deleteCustomer(req.params.id);
  await invalidateEntities(
    "customer",
    "visit",
    "prescription",
    "order",
    "delivery",
    "bill",
    "payment",
    "inventory"
  );
  sendSuccess(res, null, "Customer deleted");
}

export async function getSummary(req: Request, res: Response) {
  const data = await customerService.getCustomerSummary(req.params.id);
  sendSuccess(res, data);
}
