import { BranchRequest } from "../types";
import { Response } from "express";
import { executeTransaction } from "../services/workspace.service";
import { sendSuccess, sendCreated } from "../utils/response";
import { invalidateCache } from "../middleware/cache";
import * as todoService from "../services/todo.service";
import { listPageParamsFromQuery } from "../services/listBounds";

export async function transaction(req: BranchRequest, res: Response) {
  const data = await executeTransaction(req.body, req.branchId, req.user);
  await invalidateCache("/api/customers");
  await invalidateCache("/api/orders");
  await invalidateCache("/api/bills");
  await invalidateCache("/api/payments");
  await invalidateCache("/api/dashboard");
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
