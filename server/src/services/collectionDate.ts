import { z } from "zod";
import { AppError } from "../middleware/errorHandler";
import { istDateKey, istStartOfDay } from "../utils/date";

export const collectionDateSchema = z.iso.date().refine((day) => day <= istDateKey(new Date()), {
  message: "The collection or delivery date cannot be in the future.",
});

// Keep the actual time for same-day entries. A backdated entry only supplies a
// business day, so store the start of that IST day. createdAt remains the audit time.
export function collectionInstant(day?: string): Date {
  const now = new Date();
  if (day === undefined || day === istDateKey(now)) return now;
  const parsed = collectionDateSchema.safeParse(day);
  if (!parsed.success) throw new AppError(400, "Choose today or an earlier collection date.");
  return istStartOfDay(parsed.data);
}
