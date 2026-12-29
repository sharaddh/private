import { notifyCheckoutBill, type CheckoutBill } from "../whatsapp/checkout";
import { enqueueEventSafely, orderStatusEvent } from "../whatsapp/events";
import { captureCounterConsent } from "../whatsapp/counterConsent";
import type { JwtPayload } from "../types";
import { prisma } from "../db/prisma";
import { requireBranchId } from "../utils/scope";
import { AppError } from "../middleware/errorHandler";
import { normalizeSplits, recordPayments } from "./paymentSplits";
import { generateBillNumber } from "./bill.service";
import {
  decrementStockForOrder,
  assertStockAvailable,
  type OrderStockRef,
  type StockItemRef,
} from "./inventory.service";

interface TransactionInput {
  whatsappOptInMobile?: string;
  customerId?: string;
  customer?: {
    id?: string;
    name?: string;
    mobile?: string;
    email?: string;
    age?: number;
    gender?: string;
    address?: string;
    city?: string;
  };
  visit?: {
    visitDate?: string;
    visitType?: string;
    doctorName?: string;
    shop?: string;
    remarks?: string;
  };
  prescription?: Record<string, unknown>;
  order?: Record<string, unknown>;
  bill?: {
    items?: unknown[];
    subtotal?: number;
    discount?: number;
    totalAmount?: number;
    ayushmanApplied?: boolean;
    ayushmanDiscount?: number;
  };
  payment?: {
    amount?: number;
    mode?: string;
    paymentMode?: string;
    notes?: string;
    splits?: Array<{ mode: string; amount: number }>;
  };
  delivery?: {
    address?: string;
    expectedDeliveryDate?: string;
  };
  stockItems?: StockItemRef[];
}

export async function executeTransaction(
  body: TransactionInput,
  _branchId?: string,
  actor?: JwtPayload
): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = {};

  const stockRef: OrderStockRef | undefined = body.order
    ? (body.order as OrderStockRef)
    : Array.isArray(body.stockItems) && body.stockItems.length > 0
      ? { stockItems: body.stockItems }
      : undefined;

  await prisma.$transaction(async (tx) => {
    if (stockRef) {
      await assertStockAvailable(stockRef, tx);
    }

    let customer: any = null;
    if (body.customerId) {
      customer = await tx.customer.findUnique({
        where: { id: body.customerId, branchId: requireBranchId() },
      });
    }
    if (body.customerId && !customer) throw new AppError(404, "Customer not found in this branch");
    if (!customer && body.customer?.id) {
      customer = await tx.customer.findUnique({
        where: { id: body.customer.id, branchId: requireBranchId() },
      });
    }
    if (!customer && body.customer?.mobile) {
      customer = await tx.customer.findFirst({
        where: { mobile: body.customer.mobile, branchId: requireBranchId() },
      });
    }
    if (!customer && body.customer) {
      customer = await tx.customer.create({
        data: {
          ...body.customer,
          name: body.customer.name || body.customer.mobile || "Customer",
          customerId: `CUST-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
          branchId: requireBranchId(),
        },
      });
    }

    if (!customer) {
      customer = await tx.customer.findFirst({
        where: { branchId: requireBranchId(), name: "Walk-In Customer", mobile: null },
      });
      if (!customer) {
        customer = await tx.customer.create({
          data: {
            name: "Walk-In Customer",
            customerId: `WALK-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
            branchId: requireBranchId(),
          },
        });
      }
    }
    if (body.whatsappOptInMobile) {
      await captureCounterConsent(
        tx,
        requireBranchId(),
        customer.id,
        body.whatsappOptInMobile,
        body.customerId ? "order_entry" : "customer_registration",
        actor
      );
    }
    result.customer = customer;

    if (body.visit) {
      const visit = await tx.visit.create({
        data: {
          customerId: customer.id,
          visitDate: body.visit.visitDate ? new Date(body.visit.visitDate) : new Date(),
          visitType: (body.visit.visitType as any) || "new",
          doctorName: body.visit.doctorName,
          shop: body.visit.shop,
          remarks: body.visit.remarks,
          branchId: requireBranchId(),
        },
      });
      result.visit = visit;
      await tx.customer.update({
        where: { id: customer.id },
        data: { totalVisits: { increment: 1 } },
      });

      if (body.prescription) {
        const prescription = await tx.prescription.create({
          data: {
            customerId: customer.id,
            visitId: visit.id,
            branchId: requireBranchId(),
            ...body.prescription,
          },
        });
        result.prescription = prescription;
      }
    }

    if (body.order) {
      const { stockItems: orderStockItems, ...orderData } = body.order as Record<string, any>;
      // Normalize date-only strings (e.g. "2026-09-20") to full ISO-8601 DateTime
      // before passing to Prisma; otherwise order.create rejects with
      // "Invalid value for argument `deliveryDate`".
      for (const field of ["deliveryDate", "actualDeliveryDate", "labExpectedDate"]) {
        const val = orderData[field];
        if (val) orderData[field] = new Date(val);
      }
      const order = await tx.order.create({
        data: {
          ...orderData,
          customerId: customer.id,
          visitId: (result.visit as any)?.id,
          branchId: requireBranchId(),
          stockItems: {
            create: (Array.isArray(orderStockItems) ? orderStockItems : []).map((it: any) => ({
              sku: it.sku || "",
              quantity: it.quantity || 0,
            })),
          },
        },
      });
      const applied = await decrementStockForOrder(body.order as OrderStockRef, tx);
      // When the caller did not send explicit stock lines, persist what was
      // actually deducted so a later cancel/delete restores the correct set.
      if (!Array.isArray(orderStockItems) || orderStockItems.length === 0) {
        if (applied.length > 0) {
          await tx.orderStockItem.createMany({
            data: applied.map((ref) => ({
              orderId: order.id,
              sku: ref.sku,
              quantity: ref.quantity,
            })),
          });
        }
      }
      result.order = order;
    } else if (stockRef) {
      await decrementStockForOrder(stockRef, tx);
    }

    if (body.bill) {
      const items = (body.bill.items || []).map((it: any) => ({
        description: it.description || "",
        quantity: it.quantity || 1,
        unitPrice: it.unitPrice || 0,
      }));
      const subtotal = items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
      const discount = body.bill.discount || 0;
      const ayushmanApplied = Boolean(body.bill.ayushmanApplied);
      const ayushmanDiscount = ayushmanApplied
        ? Math.max(0, Number(body.bill.ayushmanDiscount) || 0)
        : 0;
      const totalAmount = Math.max(0, subtotal - discount);
      const paymentInput = body.payment;
      const normalized = normalizeSplits(paymentInput);
      // Driven by the normalized total rather than `payment.amount`, so a client
      // that sends only `splits` still produces a self-consistent bill.
      const advancePaid = normalized.total;
      const pendingAmount = Math.max(0, totalAmount - advancePaid);

      if (advancePaid > totalAmount) {
        throw new AppError(400, `Collected ₹${advancePaid} but the bill total is ₹${totalAmount}`);
      }

      const billNumber = await generateBillNumber(tx);
      const bill = await tx.bill.create({
        data: {
          billNumber,
          orderId: (result.order as { id: string } | undefined)?.id,
          customerId: customer.id,
          visitId: (result.visit as any)?.id,
          branchId: requireBranchId(),
          items: {
            create: items.map((it) => ({
              description: it.description,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              total: it.quantity * it.unitPrice,
            })),
          },
          stockItems: {
            create: (Array.isArray(body.stockItems) ? body.stockItems : []).map((it: any) => ({
              sku: it.sku || "",
              quantity: it.quantity || 0,
            })),
          },
          subtotal,
          discount,
          totalAmount,
          advancePaid,
          pendingAmount,
          ayushmanApplied,
          ayushmanDiscount,
        },
      });
      result.bill = bill;

      if (ayushmanApplied && ayushmanDiscount > 0) {
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            isAyushman: true,
            ayushmanLastUsedAt: new Date(),
            ayushmanUsedYear: new Date().getFullYear(),
          },
        });
      }

      if (totalAmount > 0) {
        await tx.customer.update({
          where: { id: customer.id },
          data: {
            totalSpent: { increment: totalAmount },
            pendingAmount: { increment: pendingAmount },
          },
        });
      }

      if (normalized.rows.length > 0) {
        const { payments } = await recordPayments(tx, {
          customerId: customer.id,
          billId: bill.id,
          rows: normalized.rows,
          notes: paymentInput?.notes || "Advance payment",
          branchId: requireBranchId(),
        });
        // `payment` keeps its old single-row shape for existing consumers;
        // `payments` exposes the full breakdown.
        result.payment = payments[0];
        result.payments = payments;
      }
    }

    if (body.delivery) {
      const delivery = await tx.delivery.create({
        data: {
          customerId: customer.id,
          orderId: (result.order as any)?.id,
          address: body.delivery.address,
          expectedDeliveryDate: body.delivery.expectedDeliveryDate
            ? new Date(body.delivery.expectedDeliveryDate)
            : undefined,
          branchId: requireBranchId(),
        },
      });
      result.delivery = delivery;
    }
  });

  const order = result.order as
    { status: string; id: string; customerId: string; branchId: string } | undefined;
  const event = order?.status === "Draft" ? "ORDER_CREATED" : orderStatusEvent(order?.status ?? "");
  if (order && event) {
    await enqueueEventSafely({
      eventType: event,
      entityType: "order",
      entityId: order.id,
      customerId: order.customerId,
      branchId: order.branchId,
      payload: { status: order.status },
    });
  }
  if (result.bill)
    await notifyCheckoutBill(
      result.bill as CheckoutBill,
      (result.payment as { id: string } | undefined)?.id
    );
  return result;
}
