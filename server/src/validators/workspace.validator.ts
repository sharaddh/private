import { z } from "zod";
import { visitDateSchema } from "./visit.validator";
import { splitsSchema } from "./payment.validator";

import { createOrderSchema } from "./order.validator";
import { createPrescriptionSchema } from "./prescription.validator";
import { VALID_VISIT_TYPES } from "../types";
import { catalogDefaults } from "../services/visitCatalog";

const field = z.enum(Object.keys(catalogDefaults) as [string, ...string[]]);
const optionText = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .transform((s) => s.replace(/\s+/g, " "));
const layerCount = z
  .string()
  .trim()
  .regex(
    /^0*[1-9]\d{0,2}\s*(?:l|layers?)?(?:\s+coating)?$/i,
    "Enter a positive layer count, e.g. 10L"
  )
  .transform((s) => parseInt(s, 10) + "L");
const option = z.object({ field, value: optionText });
function normalizeOption<T extends { field: string; value?: string }>(o: T, ctx: z.RefinementCtx) {
  if (!o.value) return o;
  if (o.field === "lensLayers") {
    const parsed = layerCount.safeParse(o.value);
    if (!parsed.success)
      ctx.addIssue({ code: "custom", message: "Enter a positive layer count, e.g. 10L" });
    else return { ...o, value: parsed.data };
  }
  if (o.field === "lensDesigns" && o.value.length > 60)
    ctx.addIssue({ code: "custom", message: "Use 60 characters or fewer" });
  return o;
}
export const createOptionSchema = option.transform(normalizeOption);
export const editOptionSchema = option
  .extend({ previous: optionText, value: optionText.optional() })
  .transform(normalizeOption);

const stockItems = z
  .array(z.object({ sku: z.string().trim().min(1), quantity: z.number().int().positive() }))
  .optional();
const offer = z.object({ mode: z.enum(["percent", "amount"]), value: z.number().min(0) });
const product = { price: z.number().nonnegative(), qty: z.number().int().positive().optional() };
const text = z.string().max(180);
const checkoutOrder = createOrderSchema
  .omit({ customerId: true, visitId: true, status: true, whatsappOptInMobile: true })
  .extend({
    deliveryDate: visitDateSchema.optional(),
    stockItems,
    extraFrames: z
      .array(z.object({ ...product, sku: text, brand: text, model: text, color: text }))
      .max(60)
      .optional(),
    accessoryDetails: z
      .array(z.object({ ...product, name: text.trim().min(1) }))
      .max(60)
      .optional(),
    lensDetails: z
      .array(
        z
          .object({
            sku: text.optional(),
            price: product.price.optional(),
            qty: product.qty,
            eye: z.enum(["Both", "Right", "Left"]),
            design: z.string().max(60),
            features: z.array(text).max(60).optional(),
            index: text.optional(),
            coating: text.optional(),
            layers: layerCount.optional(),
            brand: text,
            expiry: z.iso.date().optional(),
          })
          .transform((l) =>
            /^hard[\s-]*coat(?:ed)?$/i.test(l.coating?.trim() || "")
              ? { ...l, layers: undefined }
              : l
          )
      )
      .max(60)
      .optional(),
  });

export const transactionSchema = z.object({
  options: z.array(createOptionSchema).max(300).optional(),
  whatsappOptInMobile: z.string().trim().min(1).max(32).optional(),
  customerId: z.string().optional(),
  customer: z
    .object({
      _id: z.string().optional(),
      name: z.string().optional(),
      mobile: z.string().optional(),
      email: z.string().optional(),
      age: z.number().optional(),
      gender: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
    })
    .optional(),
  visit: z
    .object({
      visitDate: visitDateSchema.optional(),
      visitType: z.enum([...VALID_VISIT_TYPES, "direct_sell"]).optional(),
      doctorName: z.string().optional(),
      shop: z.string().optional(),
      remarks: z.string().optional(),
    })
    .optional(),
  prescription: createPrescriptionSchema.omit({ customerId: true, visitId: true }).optional(),
  order: checkoutOrder.optional(),
  bill: z
    .object({
      items: z
        .array(
          z.object({
            description: z.string().trim().min(1),
            quantity: z.number().int().positive().optional(),
            unitPrice: z.number().nonnegative(),
            offer: offer.optional(),
          })
        )
        .min(1),
      overall: offer.optional(),
      subtotal: z.number().optional(),
      discount: z.number().optional(),
      totalAmount: z.number().optional(),
      ayushmanApplied: z.boolean().optional(),
      ayushmanDiscount: z.number().min(0).optional(),
    })
    .optional(),
  payment: z
    .object({
      amount: z.number().min(0).optional(),
      mode: z.string().optional(),
      paymentMode: z.string().optional(),
      notes: z.string().optional(),
      splits: splitsSchema.optional(),
    })
    .optional(),
  delivery: z
    .object({
      address: z.string().optional(),
      expectedDeliveryDate: visitDateSchema.optional(),
    })
    .optional(),
  stockItems,
});
export type CheckoutInput = z.infer<typeof transactionSchema>;
