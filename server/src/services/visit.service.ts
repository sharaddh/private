import { Visit } from "../models/visit";
import { prisma } from "../db/prisma";
import { AppError } from "../middleware/errorHandler";
import { requireBranchId } from "../utils/scope";
import { boundedListArgs, type ListPageParams } from "./listBounds";

interface VisitData {
  customerId?: string;
  visitDate?: Date;
  visitType?: string;
  doctorName?: string;
  shop?: string;
  shopId?: string;
  remarks?: string;
}

const UPDATE_WHITELIST = [
  "visitDate",
  "visitType",
  "doctorName",
  "shop",
  "shopId",
  "remarks",
] as const;

export async function listVisits(customerId?: string, page: ListPageParams = {}) {
  const where: Record<string, unknown> = {};
  if (customerId) where.customerId = customerId;
  const { take, skip } = boundedListArgs(page);
  return Visit.findMany({
    where,
    orderBy: [{ visitDate: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    take,
    skip,
  });
}

export async function getVisitById(id: string) {
  const visit = await Visit.findUnique({ where: { id } });
  if (!visit) throw new AppError(404, "Visit not found");
  return visit;
}

export async function createVisit(data: VisitData) {
  if (!data.customerId) throw new AppError(400, "Customer ID is required");
  const customerId = data.customerId;
  const branchId = requireBranchId();
  return prisma.$transaction(async (tx) => {
    const updated = await tx.customer.updateMany({
      where: { id: customerId, branchId },
      data: { totalVisits: { increment: 1 } },
    });
    if (!updated.count) throw new AppError(404, "Customer not found in this branch");
    return tx.visit.create({
      data: { ...data, customerId, branchId },
    });
  });
}

export async function updateVisit(id: string, data: VisitData) {
  const existing = await Visit.findUnique({ where: { id } });
  if (!existing) throw new AppError(404, "Visit not found");

  const filtered: Record<string, unknown> = {};
  for (const key of UPDATE_WHITELIST) {
    if (key in data) {
      filtered[key] = (data as Record<string, unknown>)[key];
    }
  }
  return Visit.update({ where: { id }, data: filtered });
}

export async function deleteVisit(id: string) {
  const branchId = requireBranchId();
  return prisma.$transaction(async (tx) => {
    const visit = await tx.visit.findUnique({ where: { id, branchId } });
    if (!visit) throw new AppError(404, "Visit not found");
    const removed = await tx.visit.deleteMany({ where: { id, branchId } });
    if (!removed.count) throw new AppError(404, "Visit not found");
    await tx.customer.update({
      where: { id: visit.customerId, branchId },
      data: { totalVisits: { decrement: 1 } },
    });
    return visit;
  });
}
