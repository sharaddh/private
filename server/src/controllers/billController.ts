import { invalidateEntities } from "../middleware/cache";
import { Request, Response } from "express";
import * as billService from "../services/bill.service";
import { sendSuccess, sendCreated } from "../utils/response";

export async function create(req: Request, res: Response) {
  const { customerId, visitId, ...rest } = req.body;
  const data = await billService.createBill(rest, customerId, visitId);
  await invalidateEntities("customer", "bill", "inventory");
  sendCreated(res, data);
}

export async function update(req: Request, res: Response) {
  const data = await billService.updateBill(req.params.id, req.body);
  await invalidateEntities("customer", "bill", "inventory");
  sendSuccess(res, data);
}

export async function remove(req: Request, res: Response) {
  await billService.deleteBill(req.params.id);
  await invalidateEntities("customer", "bill", "inventory");
  sendSuccess(res, null, "Bill deleted");
}

export async function collectPayment(req: Request, res: Response) {
  const { amount, paymentMode, splits, collectionDate } = req.body;
  const data = await billService.collectBillPayment(
    req.params.id,
    Number(amount),
    paymentMode || "Cash",
    splits,
    collectionDate
  );
  await invalidateEntities("customer", "payment");
  sendSuccess(res, data);
}

export async function getById(req: Request, res: Response) {
  const data = await billService.getBillById(req.params.id);
  sendSuccess(res, data);
}

export async function list(req: Request, res: Response) {
  const { customerId, startDate, endDate, page, limit, cursor } = req.query;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : undefined);
  const data = await billService.listBills({
    billId: text(req.query.billId),
    search: text(req.query.search),
    payment: text(req.query.payment),
    sort: text(req.query.sort),
    customerId: customerId as string,
    startDate: startDate as string,
    endDate: endDate as string,
    page: page as string,
    limit: limit as string,
    cursor: cursor as string,
  });
  sendSuccess(res, data);
}
