import { invalidateEntities } from "../middleware/cache";
import { Response } from "express";
import { BranchRequest } from "../types";
import * as orderService from "../services/order.service";
import { sendSuccess, sendCreated } from "../utils/response";

export async function create(req: BranchRequest, res: Response) {
  const data = await orderService.createOrder(req.body, req.user);
  await invalidateEntities("order", "inventory");
  sendCreated(res, data);
}

export async function update(req: BranchRequest, res: Response) {
  const data = await orderService.updateOrder(req.params.id, req.body);
  await invalidateEntities("order", "inventory");
  sendSuccess(res, data);
}

export async function remove(req: BranchRequest, res: Response) {
  await orderService.deleteOrder(req.params.id);
  await invalidateEntities("order", "inventory");
  sendSuccess(res, null, "Order deleted");
}

export async function getById(req: BranchRequest, res: Response) {
  const data = await orderService.getOrderById(req.params.id);
  sendSuccess(res, data);
}

export async function list(req: BranchRequest, res: Response) {
  const { customerId, status, startDate, endDate, dateField, page, limit, cursor } = req.query;
  const data = await orderService.listOrders({
    orderId: typeof req.query.orderId === "string" ? req.query.orderId : undefined,
    deliveryView: req.query.view === "delivery",
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    customerId: customerId as string,
    status: status as string,
    startDate: startDate as string,
    endDate: endDate as string,
    dateField: dateField as string,
    page: page as string,
    limit: limit as string,
    cursor: cursor as string,
  });
  sendSuccess(res, data);
}

export async function statusCounts(req: BranchRequest, res: Response) {
  const { customerId, startDate, endDate, dateField } = req.query;
  const data = await orderService.getOrderStatusCounts({
    deliveryView: req.query.view === "delivery",
    search: typeof req.query.search === "string" ? req.query.search : undefined,
    customerId: customerId as string,
    startDate: startDate as string,
    endDate: endDate as string,
    dateField: dateField as string,
  });
  sendSuccess(res, data);
}

export async function updateStatus(req: BranchRequest, res: Response) {
  const data = await orderService.updateOrderStatus(req.params.id, {
    ...req.body,
    branchId: req.branchId,
  });
  await invalidateEntities("order", "delivery", "payment", "customer", "inventory");
  sendSuccess(res, data);
}

export async function setClassification(req: BranchRequest, res: Response) {
  const { classification } = req.body;
  const data = await orderService.setClassification(req.params.id, classification);
  await invalidateEntities("order");
  sendSuccess(res, data);
}

export async function setEyeClassification(req: BranchRequest, res: Response) {
  const { eye, status } = req.body;
  const data = await orderService.setEyeClassification(req.params.id, eye, status);
  await invalidateEntities("order");
  sendSuccess(res, data);
}

export async function setReviewed(req: BranchRequest, res: Response) {
  const { reviewed } = req.body;
  const data = await orderService.setReviewed(req.params.id, reviewed);
  await invalidateEntities("order");
  sendSuccess(res, data);
}

export async function stepBack(req: BranchRequest, res: Response) {
  const result = await orderService.stepBackOrder(req.params.id, req.body);
  await invalidateEntities("order", "delivery");
  sendSuccess(res, result);
}
