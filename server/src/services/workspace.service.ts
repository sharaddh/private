import { collectionInstant } from "./collectionDate";
import { saveVisitOptions } from "./visitCatalog";
import { withPd } from "./pd";
import { istDateKey } from "../utils/date";
import { notifyCheckoutBill, type CheckoutBill } from "../whatsapp/checkout";
import { priceVisit, money } from "./visitPricing";
import type { CheckoutInput } from "../validators/workspace.validator";
import { enqueueEvent } from "../whatsapp/events";
import { enqueueEventSafely, orderStatusEvent } from "../whatsapp/events";
import { captureCounterConsent } from "../whatsapp/counterConsent";
import type { JwtPayload } from "../types";
import { prisma, type Prisma } from "../db/prisma";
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

export async function executeTransaction(
  body: CheckoutInput,
  _branchId?: string,
  actor?: JwtPayload
): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  if (body.visit?.visitType === "direct_sell" && !body.bill?.items?.length)
    throw new AppError(400, "Add an item before saving a sale");
  if (body.delivery && !body.order) throw new AppError(400, "Delivery requires an order");
  if (body.visit?.visitType === "contact_lens" && !body.order)
    throw new AppError(400, "Contact lens details are required");

  const stockRef: OrderStockRef | undefined = body.order
    ? (body.order as OrderStockRef)
    : Array.isArray(body.stockItems) && body.stockItems.length > 0
      ? { stockItems: body.stockItems }
      : undefined;

  const saveCheckout = async (tx: Prisma.TransactionClient) => {
    let sold: StockItemRef[] = [];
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
    if (!customer && body.customer?._id) {
      customer = await tx.customer.findUnique({
        where: { id: body.customer._id, branchId: requireBranchId() },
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
            ...withPd(body.prescription),
          },
        });
        result.prescription = prescription;
      }
    }

    if (body.order) {
      const { stockItems: _stockItems, ...orderData } = body.order;
      const lenses = orderData.lensDetails ?? [];
      if (
        body.visit?.visitType === "contact_lens" &&
        (!lenses.length || lenses.some((l) => !l.expiry || l.expiry < istDateKey(new Date())))
      )
        throw new AppError(400, "Check the contact lens expiry date");
      const order = await tx.order.create({
        data: {
          ...orderData,
          deliveryDate: orderData.deliveryDate ? new Date(orderData.deliveryDate) : undefined,
          lensDetails: lenses,
          customerId: customer.id,
          visitId: (result.visit as any)?.id,
          branchId: requireBranchId(),
        },
      });
      const applied = await decrementStockForOrder(body.order as OrderStockRef, tx);
      if (applied.length)
        await tx.orderStockItem.createMany({
          data: applied.map((ref) => ({ ...ref, orderId: order.id })),
        });
      if (body.visit?.visitType === "contact_lens") {
        const dates = new Set(lenses.map((l) => l.expiry).filter((s): s is string => !!s));
        for (const date of dates)
          await enqueueEvent(
            {
              branchId: order.branchId,
              customerId: order.customerId,
              entityType: "order",
              entityId: order.id,
              eventType: "ORDER_LENS_EXPIRY",
              eventVersion: date,
              availableAt: new Date(date + "T10:00:00+05:30"),
              payload: { expiry: date },
            },
            tx
          );
      }
      result.order = order;
    } else if (stockRef) {
      sold = await decrementStockForOrder(stockRef, tx);
    }

    if (body.bill) {
      const items = (body.bill.items || []).map((it) => ({
        description: it.description || "",
        quantity: it.quantity ?? 1,
        unitPrice: it.unitPrice ?? 0,
        offer: it.offer,
      }));

      const ayushmanApplied = Boolean(body.bill.ayushmanApplied);
      if (ayushmanApplied && (!customer.isAyushman || !customer.abhaNumber))
        throw new AppError(400, "Customer is not enrolled in Ayushman");
      const ayushmanDiscount = ayushmanApplied
        ? money(
            items
              .filter((it) => /^(frame|lens|coating):/i.test(it.description))
              .reduce((sum, it) => sum + it.unitPrice * it.quantity, 0) * 0.5
          )
        : 0;
      if (ayushmanApplied && (!ayushmanDiscount || ayushmanDiscount !== body.bill.ayushmanDiscount))
        throw new AppError(400, "Check the Ayushman discount before saving");
      const priced = body.bill.overall
        ? priceVisit(items, body.bill.overall, ayushmanDiscount)
        : null;
      const subtotal =
        priced?.subtotal ?? items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
      const discount = priced?.discount ?? body.bill.discount ?? 0;
      if (priced && Math.abs(discount - (body.bill.discount ?? 0)) > 0.005)
        throw new AppError(400, "Discount changed. Review your bill.");
      if (discount < 0 || discount > subtotal) throw new AppError(400, "Invalid discount");
      const totalAmount = money(subtotal - discount);
      const paymentInput = body.payment;
      const normalized = normalizeSplits(paymentInput);
      // Driven by the normalized total rather than `payment.amount`, so a client
      // that sends only `splits` still produces a self-consistent bill.
      const advancePaid = normalized.total;
      const pendingAmount = money(Math.max(0, totalAmount - advancePaid));

      if (advancePaid > totalAmount) {
        throw new AppError(400, `Collected ₹${advancePaid} but the bill total is ₹${totalAmount}`);
      }

      const billNumber = await generateBillNumber(tx);
      const bill = await tx.bill.create({
        data: {
          billNumber,
          ...(priced?.details.length ? { discountDetails: priced.details } : {}),
          orderId: (result.order as { id: string } | undefined)?.id,
          customerId: customer.id,
          visitId: (result.visit as any)?.id,
          branchId: requireBranchId(),
          items: {
            create: items.map((it) => ({
              description: it.description,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              total: money(it.quantity * it.unitPrice),
            })),
          },
          stockItems: {
            create: sold.map((it) => ({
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
        const now = new Date(),
          year = Number(istDateKey(now).slice(0, 4));
        const used = await tx.customer.updateMany({
          where: {
            id: customer.id,
            branchId: requireBranchId(),
            isAyushman: true,
            OR: [{ ayushmanUsedYear: null }, { ayushmanUsedYear: { not: year } }],
          },
          data: { ayushmanLastUsedAt: now, ayushmanUsedYear: year },
        });
        if (!used.count) throw new AppError(400, "Ayushman discount already used this year");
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
          paymentDate: collectionInstant(
            body.visit?.visitDate ? istDateKey(body.visit.visitDate) : undefined
          ),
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
    if (body.options?.length) await saveVisitOptions(tx, requireBranchId(), body.options);
  };

  // Stock, billing and payments share one commit. Remote round trips can take
  // longer than Prisma's five-second default, even with no lock contention.
  await prisma.$transaction(saveCheckout, { timeout: 20_000 });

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
