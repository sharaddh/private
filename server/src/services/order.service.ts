import { collectionInstant } from "./collectionDate";
import { captureCounterConsent } from "../whatsapp/counterConsent";
import type { JwtPayload } from "../types";
import { Order } from "../models/order";
import { Customer } from "../models/customer";
import { Bill } from "../models/bill";

import { Prescription } from "../models/prescription";
import { prisma } from "../db/prisma";
import { paginateFind, parseDateRange, prismaDateRange } from "../utils/pagination";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import {
  decrementStockForOrder,
  restoreStockForOrder,
  assertStockAvailable,
  type OrderStockRef,
} from "./inventory.service";
import { VALID_TRANSITIONS, VALID_CLASSIFICATIONS } from "../types";
import { enqueueEventSafely, orderStatusEvent } from "../whatsapp/events";
import { collectInTransaction, notifyCollection, type Tender } from "./collection";
import type { PaginatedResult, OrderStatus } from "../types";

interface CreateOrderData {
  whatsappOptInMobile?: string;
  customerId: string;
  visitId?: string;
  frame?: string;
  frameBrand?: string;
  frameModel?: string;
  frameColor?: string;
  frameSize?: string;
  framePrice?: number;
  lens?: string;
  lensBrand?: string;
  lensType?: string;
  lensIndex?: string;
  lensPrice?: number;
  coating?: string;
  coatingPrice?: number;
  accessories?: string[];
  quantity?: number;
  deliveryDate?: string;
  status?: string;
}

interface UpdateOrderData {
  customerId?: string;
  visitId?: string;
  frame?: string;
  frameBrand?: string;
  frameModel?: string;
  frameColor?: string;
  frameSize?: string;
  framePrice?: number;
  lens?: string;
  lensBrand?: string;
  lensType?: string;
  lensIndex?: string;
  lensPrice?: number;
  coating?: string;
  coatingPrice?: number;
  accessories?: string[];
  quantity?: number;
  deliveryDate?: string;
  labAssigned?: string;
  labExpectedDate?: string;
  labRemarks?: string;
  status?: string;
  classification?: string;
  rightLensStatus?: string;
  leftLensStatus?: string;
  reviewed?: boolean;
  forwardedCount?: number;
}

interface StatusUpdateData {
  actualDeliveryDate?: string;
  status: string;
  collectPayment?: number;
  paymentMode?: string;
  splits?: unknown;
  advanceQuantity?: number;
  expectedStatus?: string;
  expectedForwardedCount?: number;
}

interface OrderFilters {
  orderId?: string;
  deliveryView?: boolean;
  search?: string;
  customerId?: string;
  status?: string;
  startDate?: string;
  endDate?: string;
  dateField?: string;
  page?: string;
  limit?: string;
  cursor?: string;
}

interface OrderResult {
  id: string;
  customerId: string;
  visitId?: string | null;
  frame?: string | null;
  frameBrand?: string | null;
  frameModel?: string | null;
  frameColor?: string | null;
  frameSize?: string | null;
  framePrice: number;
  lens?: string | null;
  lensBrand?: string | null;
  lensType?: string | null;
  lensIndex?: string | null;
  lensPrice: number;
  coating?: string | null;
  coatingPrice: number;
  accessories: string[];
  quantity: number;
  forwardedCount: number;
  deliveryDate?: Date | null;
  actualDeliveryDate?: Date | null;
  status: OrderStatus;
  labAssigned?: string | null;
  labExpectedDate?: Date | null;
  labRemarks?: string | null;
  reviewed: boolean;
  classification: string;
  rightLensStatus: string;
  leftLensStatus: string;

  prescription?: Record<string, any> | null;

  billInfo?: Record<string, any> | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StatusUpdateResult {
  order: OrderResult;
  partial: boolean;
  forwardedCount: number;

  delivery?: Record<string, any> | null;

  payment?: Record<string, any> | null;
  payments?: unknown[];

  bill?: Record<string, any> | null;
}

export async function createOrder(data: CreateOrderData, actor?: JwtPayload): Promise<OrderResult> {
  if (!data.customerId) {
    throw new AppError(400, "Customer ID is required");
  }

  const customer = await Customer.findUnique({ where: { id: data.customerId } });
  if (!customer) {
    throw new AppError(404, "Customer not found");
  }

  const branchId = requireBranchId();

  // Order row and stock deduction commit together. If the conditional
  // deduction finds insufficient stock the whole transaction rolls back, so a
  // failed order never leaves a phantom order or a partially drained shelf.
  const order = await prisma.$transaction(async (tx) => {
    await assertStockAvailable(data, tx, branchId);
    if (data.whatsappOptInMobile) {
      await captureCounterConsent(
        tx,
        branchId,
        customer.id,
        data.whatsappOptInMobile,
        "order_entry",
        actor
      );
    }

    const created = await tx.order.create({
      data: {
        customerId: data.customerId,
        visitId: data.visitId ?? null,
        frame: data.frame ?? null,
        frameBrand: data.frameBrand ?? null,
        frameModel: data.frameModel ?? null,
        frameColor: data.frameColor ?? null,
        frameSize: data.frameSize ?? null,
        framePrice: data.framePrice || 0,
        lens: data.lens ?? null,
        lensBrand: data.lensBrand ?? null,
        lensType: data.lensType ?? null,
        lensIndex: data.lensIndex ?? null,
        lensPrice: data.lensPrice || 0,
        coating: data.coating ?? null,
        coatingPrice: data.coatingPrice || 0,
        accessories: data.accessories || [],
        quantity: data.quantity || 1,
        deliveryDate: data.deliveryDate ? new Date(data.deliveryDate) : null,
        status: (data.status || "Draft") as any,
        branchId,
      },
    });

    const applied = await decrementStockForOrder(data, tx, branchId);
    // Persist exactly what was deducted so cancel/delete can restore the same
    // set (including duplicate/aggregated lines) and never over-restore.
    if (applied.length > 0) {
      await tx.orderStockItem.createMany({
        data: applied.map((ref) => ({
          orderId: created.id,
          sku: ref.sku,
          quantity: ref.quantity,
        })),
      });
    }

    return tx.order.findFirst({
      where: { id: created.id, branchId },
      include: { stockItems: true },
    });
  });

  if (!order) {
    throw new AppError(500, "Order could not be created");
  }

  await enqueueEventSafely({
    eventType: orderStatusEvent(order.status) ?? "ORDER_CREATED",
    entityType: "order",
    entityId: order.id,
    customerId: order.customerId,
    branchId: order.branchId,
    payload: { status: order.status },
  });
  return order as unknown as OrderResult;
}

const UPDATE_WHITELIST = [
  "customerId",
  "visitId",
  "frame",
  "frameBrand",
  "frameModel",
  "frameColor",
  "frameSize",
  "framePrice",
  "lens",
  "lensBrand",
  "lensType",
  "lensIndex",
  "lensPrice",
  "coating",
  "coatingPrice",
  "accessories",
  "quantity",
  "deliveryDate",
  "labAssigned",
  "labExpectedDate",
  "labRemarks",
  "status",
  "classification",
  "rightLensStatus",
  "leftLensStatus",
  "reviewed",
  "forwardedCount",
] as const;

export async function updateOrder(orderId: string, updates: UpdateOrderData): Promise<OrderResult> {
  const branchId = requireBranchId();
  const filtered: Record<string, unknown> = {};
  for (const key of UPDATE_WHITELIST) {
    if (key in updates && key !== "status") {
      const value = updates[key];
      filtered[key] =
        key === "deliveryDate" || key === "labExpectedDate"
          ? value
            ? new Date(String(value))
            : null
          : value;
    }
  }

  const existing = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    include: { stockItems: true },
  });
  if (!existing) {
    throw new AppError(404, "Order not found");
  }

  const newStatus = typeof updates.status === "string" ? updates.status : existing.status;

  // A generic edit can also carry `status` (the edit form sends it). Applying
  // that as a blind write would bypass the cancel/restore guards, so the status
  // change is claimed atomically and the stock transition is applied in the
  // same transaction. Non-status fields write unconditionally.
  const order = await prisma.$transaction(async (tx) => {
    if (Object.keys(filtered).length > 0) {
      await tx.order.updateMany({ where: { id: orderId, branchId }, data: filtered as any });
    }

    if (newStatus !== existing.status) {
      const claim = await tx.order.updateMany({
        where: { id: orderId, branchId, status: existing.status },
        data: { status: newStatus, forwardedCount: 0 } as any,
      });
      if (claim.count === 0) {
        throw new AppError(409, "Order was updated concurrently; refresh and retry");
      }
      if (newStatus === "Cancelled") {
        await restoreStockForOrder(existing as OrderStockRef, tx, branchId);
      } else if (existing.status === "Cancelled") {
        await decrementStockForOrder(existing as OrderStockRef, tx, branchId);
      }
    }

    const fresh = await tx.order.findFirst({
      where: { id: orderId, branchId },
      include: { stockItems: true },
    });
    if (!fresh) throw new AppError(404, "Order not found");
    return fresh;
  });

  if (order.status !== existing.status) {
    const eventType = orderStatusEvent(order.status);
    if (eventType) {
      await enqueueEventSafely({
        eventType,
        entityType: "order",
        entityId: order.id,
        customerId: order.customerId,
        branchId: order.branchId,
        payload: { fromStatus: existing.status, toStatus: order.status },
      });
    }
  }
  return order as unknown as OrderResult;
}

export async function deleteOrder(orderId: string): Promise<void> {
  const branchId = requireBranchId();
  const order = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    include: { stockItems: true },
  });
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  await prisma.$transaction(async (tx) => {
    // Remove RESTRICT children, then claim the delete. Only the transaction
    // whose DELETE actually removes the row restores stock, so a concurrent
    // double-delete restores exactly once.
    await tx.orderStockItem.deleteMany({ where: { orderId } });
    const claimed = await tx.order.deleteMany({ where: { id: orderId, branchId } });
    if (claimed.count === 0) {
      throw new AppError(404, "Order not found");
    }
    if (Array.isArray(order.stockItems) && order.stockItems.length > 0) {
      await restoreStockForOrder(order as OrderStockRef, tx, branchId);
    }
  });
}

export async function getOrderById(orderId: string): Promise<OrderResult> {
  const order = await Order.findUnique({
    where: { id: orderId },
    include: { customer: { select: { name: true, mobile: true, customerId: true } } },
  });
  if (!order) {
    throw new AppError(404, "Order not found");
  }
  return order as unknown as OrderResult;
}

export function buildOrderWhere(filters: OrderFilters): Record<string, unknown> {
  const where: Record<string, unknown> = {};

  if (filters.orderId) where.id = filters.orderId;
  const query = filters.search?.trim().slice(0, 100);
  if (query) {
    const contains = (value: string) => ({
      contains: value.replace(/[\\%_]/g, "\\$&"),
      mode: "insensitive",
    });
    const digits = query.replace(/\D/g, "");
    const id = query.replace(/^ORD-/i, "");
    where.OR = [
      ...(id ? [{ id: contains(id) }] : []),
      { customer: { name: contains(query) } },
      { customer: { customerId: contains(query) } },
      ...(/^[+\d ()-]+$/.test(query) && digits
        ? [
            {
              customer: {
                mobile: contains(
                  digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits
                ),
              },
            },
          ]
        : []),
      { bills: { some: { billNumber: contains(query) } } },
      ...(filters.deliveryView
        ? [
            {
              visit: {
                bills: { some: { orderId: null, status: "Active", billNumber: contains(query) } },
              },
            },
            { frameColor: contains(query) },
            { frameSize: contains(query) },
            { lensType: contains(query) },
            { frame: contains(query) },
            { lens: contains(query) },
            { coating: contains(query) },
            { lensIndex: contains(query) },
            ...(query.includes(" ")
              ? [
                  {
                    AND: query
                      .split(/\s+/)
                      .slice(0, 6)
                      .map((part) => ({
                        OR: [
                          "frameBrand",
                          "frameModel",
                          "frameColor",
                          "lensBrand",
                          "lensType",
                          "coating",
                        ].map((key) => ({ [key]: contains(part) })),
                      })),
                  },
                ]
              : []),
          ]
        : []),
      { frameBrand: contains(query) },
      { frameModel: contains(query) },
      { lensBrand: contains(query) },
    ];
  }
  if (filters.customerId) {
    where.customerId = filters.customerId;
  }
  if (filters.status) {
    const statuses = String(filters.status)
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    where.status = statuses.length > 1 ? { in: statuses as any[] } : { equals: statuses[0] as any };
  }

  const { start, end } = parseDateRange({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  const dateRange = prismaDateRange(filters.dateField || "createdAt", start, end);
  if (dateRange) {
    Object.assign(where, dateRange);
  }

  return where;
}

/**
 * Per-status order counts for a filter scope (date range / customer), excluding
 * the status filter itself so every tab has a count. Uses a cheap groupBy that
 * returns one row per status instead of materialising every order.
 */
export async function getOrderStatusCounts(filters: OrderFilters): Promise<Record<string, number>> {
  const where = buildOrderWhere({ ...filters, status: undefined });
  const grouped = await Order.groupBy({
    by: ["status"],
    where,
    _count: true,
  } as any);
  const counts: Record<string, number> = {};
  for (const row of grouped as unknown as Array<{ status: string; _count: number }>) {
    counts[row.status] = row._count;
  }
  return counts;
}

export async function listOrders(filters: OrderFilters): Promise<PaginatedResult<OrderResult>> {
  const where = buildOrderWhere(filters);

  const orderBy = filters.deliveryView
    ? filters.dateField === "actualDeliveryDate"
      ? [{ actualDeliveryDate: { sort: "desc", nulls: "last" } }, { id: "desc" }]
      : [{ deliveryDate: { sort: "asc", nulls: "last" } }, { id: "asc" }]
    : [{ createdAt: "desc" }, { id: "desc" }];

  const result = (await paginateFind(
    (args) =>
      Order.findMany({
        ...args,
        include: {
          customer: { select: { name: true, mobile: true } },
          ...(filters.customerId
            ? {
                deliveries: {
                  where: { branchId: requireBranchId(), customerId: filters.customerId },
                  orderBy: { createdAt: "desc" as const },
                  take: 1,
                  select: {
                    address: true,
                    status: true,
                    expectedDeliveryDate: true,
                    actualDeliveryDate: true,
                  },
                },
              }
            : {}),
        },
      }),
    (w) => Order.count({ where: w }),
    { page: filters.page, limit: filters.limit, cursor: filters.cursor },
    { where, orderBy }
  )) as unknown as PaginatedResult<OrderResult>;

  if (result.data.length) {
    const uniqueVisitIds = [...new Set(result.data.flatMap((o) => (o.visitId ? [o.visitId] : [])))];
    // Batch-fetch prescriptions per visit (avoids N+1). Only the columns the
    // client renders (eye data) are selected to keep response egress low.
    const prescriptions =
      filters.deliveryView || !uniqueVisitIds.length
        ? []
        : await Prescription.findMany({
            where: { visitId: { in: uniqueVisitIds } },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            select: {
              id: true,
              visitId: true,
              rightEye: true,
              leftEye: true,
              pd: true,
              notes: true,
            },
          });
    const rxByVisit = new Map(prescriptions.reverse().map((p: any) => [String(p.visitId), p]));

    // Batch-fetch bill per order via visitId (avoids N+1). Only the fields the
    // client reads (id/total/pending) are selected.
    const bills = await Bill.findMany({
      where: {
        status: "Active",
        OR: [
          { orderId: { in: result.data.map((o) => o.id) } },
          { orderId: null, visitId: { in: uniqueVisitIds } },
        ],
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true,
        visitId: true,
        orderId: true,
        customerId: true,
        billNumber: true,
        totalAmount: true,
        pendingAmount: true,
        status: true,
      },
    });
    bills.reverse();
    const billByVisit = new Map(bills.filter((b) => !b.orderId).map((b) => [b.visitId, b]));
    const billByOrder = new Map(bills.filter((b) => b.orderId).map((b) => [b.orderId, b]));
    result.data = result.data.map((o: OrderResult) => {
      const vId = o.visitId;
      const match = billByOrder.get(o.id) ?? (vId ? billByVisit.get(vId) : null);
      const billInfo = match?.customerId === o.customerId ? match : null;
      const prescription = vId ? rxByVisit.get(vId) || null : null;
      return { ...o, billInfo, prescription } as unknown as OrderResult;
    });
  }

  return result;
}

export async function updateOrderStatus(
  orderId: string,
  statusData: StatusUpdateData
): Promise<StatusUpdateResult> {
  const branchId = requireBranchId();
  const order = await prisma.order.findFirst({
    where: { id: orderId, branchId },
    include: { stockItems: true },
  });
  if (!order) {
    throw new AppError(404, "Order not found");
  }

  const currentForwarded = order.forwardedCount || 0;
  if (
    (statusData.expectedStatus !== undefined && statusData.expectedStatus !== order.status) ||
    (statusData.expectedForwardedCount !== undefined &&
      statusData.expectedForwardedCount !== currentForwarded)
  ) {
    throw new AppError(409, `Order already updated. Current stage is "${order.status}".`);
  }

  const allowed = VALID_TRANSITIONS[order.status] || [];
  if (!allowed.includes(statusData.status)) {
    throw new AppError(
      400,
      `Cannot transition from "${order.status}" to "${statusData.status}". Allowed: ${allowed.join(", ") || "none"}`
    );
  }

  const qty = order.quantity || 1;
  const remaining = qty - currentForwarded;
  const advQty = statusData.advanceQuantity ?? remaining;
  if (!Number.isInteger(advQty) || advQty <= 0 || advQty > remaining) {
    throw new AppError(409, "Order quantity changed. Check the remaining pairs and try again.");
  }
  const newForwarded = currentForwarded + advQty;

  const oldStatus = order.status;
  const fullTransition = newForwarded >= qty;
  if (
    statusData.actualDeliveryDate !== undefined &&
    (!fullTransition || statusData.status !== "Delivered")
  ) {
    throw new AppError(400, "Set the delivery date only at final delivery");
  }
  const updateData: Record<string, unknown> = {};
  if (fullTransition) {
    updateData.status = statusData.status;
    updateData.forwardedCount = 0;
    if (statusData.status === "Delivered") {
      updateData.actualDeliveryDate = collectionInstant(statusData.actualDeliveryDate);
    }
  } else {
    updateData.forwardedCount = newForwarded;
  }

  // Claim the status row atomically. The `status`/`forwardedCount` predicate
  // means two simultaneous requests (double-tap cancel, cancel vs. deliver)
  // cannot both win: only the request that actually flips the row may touch
  // stock. The loser gets a 409 instead of double-restoring inventory.
  const { updatedOrder, delivery, receipt } = await prisma.$transaction(async (tx) => {
    const claim = await tx.order.updateMany({
      where: {
        id: orderId,
        branchId,
        status: oldStatus,
        quantity: order.quantity,
        forwardedCount: order.forwardedCount,
      },
      data: updateData as any,
    });
    if (claim.count === 0) {
      throw new AppError(409, "Order was updated concurrently; refresh and retry");
    }

    if (fullTransition) {
      if (statusData.status === "Cancelled" && oldStatus !== "Cancelled") {
        await restoreStockForOrder(order as OrderStockRef, tx, branchId);
      } else if (oldStatus === "Cancelled" && statusData.status !== "Cancelled") {
        await decrementStockForOrder(order as OrderStockRef, tx, branchId);
      }
    }

    const fresh = await tx.order.findFirst({
      where: { id: orderId, branchId },
      include: { stockItems: true },
    });
    if (!fresh) throw new AppError(404, "Order not found");
    let delivery;
    if (fullTransition && ["Ready", "Delivered", "Cancelled"].includes(statusData.status)) {
      const existing = await tx.delivery.findFirst({ where: { branchId, orderId } });
      if (existing)
        delivery = await tx.delivery.update({
          where: { id: existing.id },
          data: {
            status: statusData.status,
            ...(statusData.status === "Delivered"
              ? { actualDeliveryDate: fresh.actualDeliveryDate }
              : {}),
          },
        });
    }
    let receipt;
    if (statusData.collectPayment || statusData.splits) {
      if (!fullTransition || statusData.status !== "Delivered")
        throw new AppError(400, "Collect payment only at final delivery");
      receipt = await collectInTransaction(
        tx,
        { order: fresh },
        statusData,
        `Collected on delivery (order ${order.id})`,
        fresh.actualDeliveryDate ?? undefined
      );
    }
    return { updatedOrder: fresh, delivery, receipt };
  });
  if (fullTransition && updatedOrder.status !== oldStatus) {
    const eventType = orderStatusEvent(updatedOrder.status);
    if (eventType) {
      await enqueueEventSafely({
        eventType,
        entityType: "order",
        entityId: updatedOrder.id,
        customerId: updatedOrder.customerId,
        branchId: updatedOrder.branchId,
        payload: { fromStatus: oldStatus, toStatus: updatedOrder.status },
      });
    }
  }

  const result: StatusUpdateResult = {
    order: updatedOrder as unknown as OrderResult,
    partial: !fullTransition,
    forwardedCount: fullTransition ? 0 : newForwarded,
  };

  if (delivery) result.delivery = delivery;
  if (receipt) {
    await notifyCollection(receipt);
    Object.assign(result, receipt);
  }
  return result;
}

export async function collectOrderPayment(orderId: string, tender: Tender) {
  const branchId = requireBranchId();
  const receipt = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findFirst({ where: { id: orderId, branchId } });
    if (!order) throw new AppError(404, "Order not found");
    return collectInTransaction(tx, { order }, tender, `Collected for order ${orderId}`);
  });
  await notifyCollection(receipt);
  return receipt;
}

export async function setClassification(
  orderId: string,
  classification: string
): Promise<OrderResult> {
  if (!(VALID_CLASSIFICATIONS as readonly string[]).includes(classification)) {
    throw new AppError(400, "Invalid classification");
  }

  const existing = await Order.findUnique({ where: { id: orderId } });
  if (!existing) {
    throw new AppError(404, "Order not found");
  }
  const order = await Order.update({ where: { id: orderId }, data: { classification } as any });
  return order as unknown as OrderResult;
}

export async function setEyeClassification(
  orderId: string,
  eye: "right" | "left",
  status: string
): Promise<OrderResult> {
  if (!["right", "left"].includes(eye)) {
    throw new AppError(400, 'eye must be "right" or "left"');
  }
  if (!(VALID_CLASSIFICATIONS as readonly string[]).includes(status)) {
    throw new AppError(400, "Invalid status");
  }

  const existing = await Order.findUnique({ where: { id: orderId } });
  if (!existing) {
    throw new AppError(404, "Order not found");
  }
  const field = eye === "right" ? "rightLensStatus" : "leftLensStatus";
  const order = await Order.update({
    where: { id: orderId },
    data: { [field]: status } as any,
  });
  return order as unknown as OrderResult;
}

export async function setReviewed(orderId: string, reviewed: boolean): Promise<OrderResult> {
  const existing = await Order.findUnique({ where: { id: orderId } });
  if (!existing) {
    throw new AppError(404, "Order not found");
  }
  const order = await Order.update({ where: { id: orderId }, data: { reviewed } });
  return order as unknown as OrderResult;
}

// A correction is not a new fulfillment event. Never collect money, move
// inventory or issue a second WhatsApp notification on a backward step.
export async function stepBackOrder(
  orderId: string,
  input: {
    expectedStatus: string;
    expectedForwardedCount: number;
    expectedUpdatedAt: string;
    undoQuantity?: number;
  }
) {
  const branchId = requireBranchId();
  const previous: Record<string, string> = {
    Ready: "In Lab",
    "In Lab": "Ordered",
    Ordered: "Draft",
  };
  const { expectedStatus: status, expectedForwardedCount: count, undoQuantity } = input;
  if (!["Draft", "Ordered", "In Lab", "Ready"].includes(status) || (!count && !previous[status]))
    throw new AppError(400, "No earlier processing stage");
  if (count ? !undoQuantity || undoQuantity > count : undoQuantity !== undefined)
    throw new AppError(400, "Check the number of pairs to undo");
  return prisma.$transaction(async (tx) => {
    const claim = await tx.order.updateMany({
      where: {
        id: orderId,
        branchId,
        status,
        forwardedCount: count,
        updatedAt: new Date(input.expectedUpdatedAt),
        actualDeliveryDate: null,
      },
      data: count ? { forwardedCount: count - undoQuantity! } : { status: previous[status] },
    });
    if (!claim.count)
      throw new AppError(409, "This order changed. Review its current stage before going back.");
    if (
      await tx.delivery.findFirst({
        where: {
          branchId,
          orderId,
          OR: [{ status: { notIn: ["Ready", "Pending"] } }, { actualDeliveryDate: { not: null } }],
        },
        select: { id: true },
      })
    )
      throw new AppError(409, "Check this order in Delivery before changing its stage.");
    if (!count && status === "Ready")
      await tx.delivery.updateMany({
        where: { branchId, orderId, status: "Ready" },
        data: { status: "Pending" },
      });
    const order = await tx.order.findFirstOrThrow({ where: { id: orderId, branchId } });
    return { order, partial: order.forwardedCount > 0, forwardedCount: order.forwardedCount };
  });
}
