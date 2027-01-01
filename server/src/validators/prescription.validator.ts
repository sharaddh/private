import { z } from "zod";

const eyeSchema = z.object({
  sph: z.number().optional(),
  cyl: z.number().optional(),
  axis: z.number().optional(),
  va: z.string().optional(),
  add: z.number().optional(),
  auto: z.boolean().optional(),
  prism: z.union([z.number(), z.string()]).optional(),
  h: z.union([z.number(), z.string()]).optional(),
  v: z.union([z.number(), z.string()]).optional(),
});

export const createPrescriptionSchema = z.object({
  customerId: z.string().min(1),
  visitId: z.string().optional(),
  rightEye: z
    .object({
      dv: eyeSchema.optional(),
      nv: eyeSchema.optional(),
      pc: eyeSchema.optional(),
    })
    .optional(),
  leftEye: z
    .object({
      dv: eyeSchema.optional(),
      nv: eyeSchema.optional(),
      pc: eyeSchema.optional(),
    })
    .optional(),
  pdLeft: z.string().optional(),
  pdRight: z.string().optional(),
  pd: z.string().optional(),
  problems: z.string().optional(),
  notes: z.string().optional(),
});

export const updatePrescriptionSchema = createPrescriptionSchema.partial();
