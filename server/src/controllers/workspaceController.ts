import { BranchRequest } from "../types";
import { Response } from "express";
import { executeTransaction } from "../services/workspace.service";
import { sendSuccess, sendCreated } from "../utils/response";
import { invalidateEntities, type CacheEntity } from "../middleware/cache";
import * as todoService from "../services/todo.service";
import { listPageParamsFromQuery } from "../services/listBounds";

export async function transaction(req: BranchRequest, res: Response) {
  const data = await executeTransaction(req.body, req.branchId, req.user);
  const changed: CacheEntity[] = ["customer"];
  if (data.visit) changed.push("visit");
  if (data.prescription) changed.push("prescription");
  if (data.order) changed.push("order");
  if (data.bill) changed.push("bill");
  if (data.payment) changed.push("payment");
  if (data.delivery) changed.push("delivery");
  if (data.order || req.body.stockItems?.length) changed.push("inventory");
  await invalidateEntities(...changed);
  sendSuccess(res, data, "Transaction completed");
}

export async function listTodos(req: BranchRequest, res: Response) {
  const todos = await todoService.listTodos(listPageParamsFromQuery(req.query));
  sendSuccess(res, todos);
}

export async function createTodo(req: BranchRequest, res: Response) {
  const todo = await todoService.createTodo(req.body);
  sendCreated(res, todo, "Todo created");
}

export async function toggleTodo(req: BranchRequest, res: Response) {
  const todo = await todoService.updateTodo(req.params.id, { done: !!req.body.done });
  sendSuccess(res, todo);
}

export async function deleteTodo(req: BranchRequest, res: Response) {
  await todoService.deleteTodo(req.params.id);
  sendSuccess(res, null, "Todo deleted");
}
