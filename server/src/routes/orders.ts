import { Router } from "express";
import { prisma } from "../db/prisma";
import { Order } from "../models/order";
import { Bill } from "../models/bill";
import { Customer } from "../models/customer";
import { authenticate } from "../middleware/auth";
import { validate } from "../middleware/validate";
import { audit } from "../middleware/audit";
import { asyncHandler } from "../middleware/asyncHandler";
import { AppError } from "../middleware/errorHandler";
import { invalidateCache } from "../middleware/cache";
import { requireBranchId } from "../utils/scope";
import { enqueueEventSafely, paymentEventType } from "../whatsapp/events";
import { cancelRemindersForBill } from "../whatsapp/reminders";
import {
  createOrderSchema,
  updateOrderSchema,
  statusUpdateSchema,
  classifyOrderSchema,
  classifyEyeSchema,
  collectPaymentSchema,
} from "../validators/order.validator";
import { normalizeSplits, recordPayments, type PaymentSplit } from "../services/paymentSplits";
import * as orderController from "../controllers/orderController";

const router = Router();

// These reads determine which stage actions are available. Never serve stale stages.
router.get("/", authenticate, asyncHandler(orderController.list));

router.get("/status-counts", authenticate, asyncHandler(orderController.statusCounts));

router.post(
  "/",
  authenticate,
  audit,
  validate(createOrderSchema, "body"),
  asyncHandler(async (req, res) => {
    const customer = await Customer.findUnique({ where: { id: req.body.customerId } });
    if (!customer) throw new AppError(404, "Customer not found");
    await orderController.create(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.get("/:id", authenticate, asyncHandler(orderController.getById));

router.put(
  "/:id",
  authenticate,
  audit,
  validate(updateOrderSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.update(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/classify",
  authenticate,
  validate(classifyOrderSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.setClassification(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/classify-eye",
  authenticate,
  validate(classifyEyeSchema, "body"),
  asyncHandler(async (req, res) => {
    await orderController.setEyeClassification(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/review",
  authenticate,
  asyncHandler(async (req, res) => {
    await orderController.setReviewed(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

router.patch(
  "/:id/status",
  authenticate,
  validate(statusUpdateSchema, "body"),
  asyncHandler(orderController.updateStatus)
);

router.patch(
  "/:id/collect-payment",
  authenticate,
  validate(collectPaymentSchema, "body"),
  async (req, res) => {
    try {
      const { collectPayment, paymentMode, splits } = req.body;
      if (!collectPayment || collectPayment <= 0) {
        return res.status(400).json({ success: false, message: "Invalid payment amount" });
      }

      const order = await Order.findUnique({ where: { id: req.params.id } });
      if (!order) return res.status(404).json({ success: false, message: "Order not found" });

      let bill = await Bill.findFirst({ where: { visitId: order.visitId || order.id } });
      if (!bill) {
        bill = await Bill.findFirst({
          where: { customerId: order.customerId },
          orderBy: { createdAt: "desc" },
        });
      }
      if (!bill) {
        return res.status(404).json({ success: false, message: "No bill found for this order" });
      }
      if (bill.pendingAmount <= 0) {
        return res.status(400).json({ success: false, message: "No pending amount on this bill" });
      }

      const normalized = normalizeSplits({ collectPayment, paymentMode, splits });
      const targetBill = bill;
      let rows: PaymentSplit[];
      if (normalized.usedSplits) {
        if (normalized.total > targetBill.pendingAmount) {
          throw new AppError(
            400,
            `Collected â‚¹${normalized.total} but only â‚¹${targetBill.pendingAmount} is pending on this bill`
          );
        }
        rows = normalized.rows;
      } else {
        // Unchanged legacy behaviour: the silent Math.min cap.
        const actualCollect = Math.min(collectPayment, targetBill.pendingAmount);
        rows = normalized.rows.map((row) => ({ ...row, amount: actualCollect }));
      }

      const collected = rows.reduce((sum, row) => sum + row.amount, 0);
      const newAdvancePaid = (targetBill.advancePaid || 0) + collected;
      const newPendingAmount = Math.max(0, (targetBill.totalAmount || 0) - newAdvancePaid);

      // Payment, bill and customer move together: a failure part-way used to
      // leave a payment row against an unreduced balance.
      const { payments } = await prisma.$transaction(async (tx) => {
        const written = await recordPayments(tx, {
          customerId: order.customerId,
          billId: targetBill.id,
          rows,
          notes: `Collected after delivery (order ${order.id})`,
          branchId: requireBranchId(),
        });
        await tx.bill.update({
          where: { id: targetBill.id },
          data: { advancePaid: newAdvancePaid, pendingAmount: newPendingAmount },
        });
        await tx.customer.update({
          where: { id: order.customerId },
          data: { pendingAmount: { decrement: collected } },
        });
        return written;
      });

      if (newPendingAmount <= 0) {
        await cancelRemindersForBill(targetBill.id, "bill_settled");
      }
      const collectPaymentRow = payments[0] as { id?: string } | undefined;
      if (collectPaymentRow?.id) {
        await enqueueEventSafely({
          eventType: paymentEventType(newPendingAmount),
          entityType: "payment",
          entityId: collectPaymentRow.id,
          customerId: order.customerId,
          branchId: order.branchId,
          payload: {
            billId: targetBill.id,
            paymentId: collectPaymentRow.id,
            amount: collected,
          },
        });
      }

      invalidateCache("/api/orders");
      invalidateCache("/api/dashboard");

      res.json({
        success: true,
        data: {
          payment: payments[0],
          payments,
          bill: { ...bill, advancePaid: newAdvancePaid, pendingAmount: newPendingAmount },
        },
      });
    } catch (err: any) {
      res.status(400).json({ success: false, message: err.message });
    }
  }
);

router.delete(
  "/:id",
  authenticate,
  audit,
  asyncHandler(async (req, res) => {
    await orderController.remove(req, res);
    invalidateCache("/api/orders");
    invalidateCache("/api/dashboard");
  })
);

export default router;
