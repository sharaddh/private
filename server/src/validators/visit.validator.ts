import { z } from "zod";
import { VALID_VISIT_TYPES } from "../types";

export const visitDateSchema = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export const createVisitSchema = z.object({
  customerId: z.string().min(1),
  visitDate: visitDateSchema.transform((value) => new Date(value)).optional(),
  visitType: z.enum(VALID_VISIT_TYPES).optional(),
  doctorName: z.string().optional(),
  shopId: z.string().optional(),
  remarks: z.string().optional(),
});

export const updateVisitSchema = z
  .object({
    visitDate: visitDateSchema.transform((value) => new Date(value)).optional(),
    visitType: z.enum(VALID_VISIT_TYPES).optional(),
    doctorName: z.string().optional(),
    shopId: z.string().optional(),
    remarks: z.string().optional(),
  })
  .strict();
