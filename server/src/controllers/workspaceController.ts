import { z } from "zod";
import { getVisitCatalog, saveVisitOptions, editVisitOption } from "../services/visitCatalog";
import { BranchRequest } from "../types";
import { prisma } from "../db/prisma";
import { requireBranchId } from "../utils/scope";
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

const taskChanges = z
  .object({
    task: z.string().trim().min(1).optional(),
    notes: z.string().optional(),
    done: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "No task changes supplied");

export async function toggleTodo(req: BranchRequest, res: Response) {
  const changes = taskChanges.safeParse(req.body);
  if (!changes.success) {
    res.status(400).json({ success: false, message: "Invalid task changes" });
    return;
  }
  const todo = await todoService.updateTodo(req.params.id, changes.data);
  sendSuccess(res, todo);
}

export async function deleteTodo(req: BranchRequest, res: Response) {
  await todoService.deleteTodo(req.params.id);
  sendSuccess(res, null, "Todo deleted");
}

export async function options(_req: BranchRequest, res: Response) {
  const data = await prisma.visitOption.findMany({
    where: { branchId: requireBranchId() },
    select: { field: true, value: true },
    orderBy: { value: "asc" },
  });
  sendSuccess(res, data);
}

export async function catalog(_req: BranchRequest, res: Response) {
  sendSuccess(res, await getVisitCatalog(prisma, requireBranchId()));
}
export async function addOption(req: BranchRequest, res: Response) {
  const branchId = requireBranchId();
  const saved = await prisma.$transaction((tx) => saveVisitOptions(tx, branchId, [req.body]));
  sendSuccess(res, { ...saved, ...req.body });
}
export async function editOption(req: BranchRequest, res: Response) {
  const branchId = requireBranchId();
  await prisma.$transaction((tx) => editVisitOption(tx, branchId, req.body));
  sendSuccess(res, null);
}
