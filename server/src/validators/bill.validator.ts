import { collectionDateSchema } from "../services/collectionDate";
import { z } from "zod";
import { VALID_PAYMENT_MODES } from "../types";
import { splitsSchema } from "./payment.validator";

export const createBillSchema = z
  .object({
    customerId: z.string().min(1),
    pickupDiscount: z
      .object({ mode: z.enum(["amount", "percent"]), value: z.number().min(0) })
      .optional(),
    visitId: z.string().optional(),
    orderId: z.string().min(1).optional(),
    items: z
      .array(
        z.object({
          description: z.string().min(1),
          quantity: z.number().min(0).optional(),
          unitPrice: z.number().min(0).optional(),
        })
      )
      .optional(),
    discount: z.number().min(0).optional(),
    tax: z.number().min(0).optional(),
    advancePaid: z.number().min(0).optional(),
    // Ayushman Bharat Scheme fields
    ayushmanApplied: z.boolean().optional(),
    ayushmanDiscount: z.number().min(0).optional(),
  })
  .strict();

export const updateBillSchema = z
  .object({
    pickupOffer: z
      .object({
        mode: z.enum(["percent", "amount"]),
        value: z.number().positive(),
        updatedAt: z.string().datetime(),
      })
      .optional(),
    items: z
      .array(
        z.object({
          description: z.string().min(1),
          quantity: z.number().min(0).optional(),
          unitPrice: z.number().min(0).optional(),
        })
      )
      .optional(),
    discount: z.number().min(0).optional(),
    tax: z.number().min(0).optional(),
    advancePaid: z.number().min(0).optional(),
    status: z.enum(["Active", "Cancelled"]).optional(),
    // Ayushman Bharat Scheme fields
    ayushmanApplied: z.boolean().optional(),
    ayushmanDiscount: z.number().min(0).optional(),
  })
  .strict();

export const collectPaymentSchema = z
  .object({
    collectionDate: collectionDateSchema.optional(),
    amount: z.number().positive("Payment amount must be positive"),
    paymentMode: z.enum(VALID_PAYMENT_MODES).optional(),
    splits: splitsSchema.optional(),
  })
  .strict();
