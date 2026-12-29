import { createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import { logger } from "../utils/logger";
import type { NotificationEventInput } from "./types";
import { recordCheckoutPermission } from "./counterConsent";
import { requestWhatsAppWorkerTick } from "./wake";

type DbClient = typeof prisma | Prisma.TransactionClient;

export function eventIdFor(input: {
  branchId: string;
  eventType: string;
  entityType: string;
  entityId: string;
  eventVersion?: string;
}): string {
  const key = [
    input.branchId,
    input.eventType,
    input.entityType,
    input.entityId,
    input.eventVersion || "v1",
  ].join("|");
  return createHash("sha256").update(key).digest("hex");
}

export async function enqueueEvent(
  input: NotificationEventInput,
  db: DbClient = prisma
): Promise<{ id: string; created: boolean }> {
  const eventId = eventIdFor(input);
  // ON CONFLICT keeps a duplicate event from aborting the checkout transaction.
  const [row] = await db.whatsAppOutbox.createManyAndReturn({
    data: {
      branchId: input.branchId,
      eventId,
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      customerId: input.customerId,
      eventVersion: input.eventVersion || "v1",
      availableAt: input.availableAt,
      occurredAt: input.occurredAt || new Date(),
      payload: (input.payload || {}) as Prisma.InputJsonValue,
    },
    select: { id: true },
    skipDuplicates: true,
  });
  if (row) return { id: row.id, created: true };
  const existing = await db.whatsAppOutbox.findUniqueOrThrow({
    where: { eventId },
    select: { id: true },
  });
  return { id: existing.id, created: false };
}

export async function enqueueEventSafely(input: NotificationEventInput): Promise<void> {
  try {
    // Publish the event and its phone-bound permission together. Replaying
    // an old confirmation must never re-enable a customer who sent STOP.
    const result =
      input.eventType === "ORDER_CONFIRMED" && input.entityType === "order"
        ? await prisma.$transaction(async (tx) => {
            const event = await enqueueEvent(input, tx);
            if (event.created)
              await recordCheckoutPermission(tx, input.branchId, input.customerId, input.entityId);
            return event;
          })
        : await enqueueEvent(input);
    if (result.created) {
      const delay = (input.availableAt?.getTime() ?? 0) - Date.now();
      // The durable queue survives a restart. Wake the inline worker when a delayed receipt becomes due.
      if (delay > 0) setTimeout(() => requestWhatsAppWorkerTick("wake:event"), delay).unref();
      else requestWhatsAppWorkerTick("wake:event");
    }
  } catch (err) {
    logger.error("Failed to persist WhatsApp outbox event", {
      eventType: input.eventType,
      entityType: input.entityType,
      entityId: input.entityId,
      error: (err as Error).message,
    });
  }
}

export function orderStatusEvent(status: string): NotificationEventInput["eventType"] | null {
  switch (status) {
    case "Ordered":
      return "ORDER_CONFIRMED";
    case "In Lab":
      return "ORDER_PROCESSING";
    case "Ready":
      return "ORDER_READY";
    case "Delivered":
      return "ORDER_DELIVERED";
    case "Cancelled":
      return "ORDER_CANCELLED";
    default:
      return null;
  }
}

export function paymentEventType(pendingAmount: number): NotificationEventInput["eventType"] {
  return pendingAmount > 0 ? "PAYMENT_PARTIALLY_RECEIVED" : "PAYMENT_RECEIVED";
}
