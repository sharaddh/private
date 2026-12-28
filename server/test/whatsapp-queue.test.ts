import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { prisma } from "../src/db/prisma";
import { skipDisabledOrderEvents } from "../src/whatsapp/outbox";

const target = new URL(process.env.DATABASE_URL ?? "");
if (
  target.pathname !== "/kmj_tx_test" ||
  !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname) ||
  target.searchParams.has("host")
) {
  throw new Error("Use a local disposable kmj_tx_test database for WhatsApp queue tests");
}

it("skips only untouched disabled order events and preserves confirmations and scheduled messages", async () => {
  const rollback = new Error("rollback queue test");
  await expect(
    prisma.$transaction(async (tx) => {
      // Prisma stores UTC timestamps without a timezone. The worker can have
      // a different session timezone from the connection that queued the job.
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      const branchId = randomUUID();
      await tx.branch.create({
        data: { id: branchId, name: "Queue test", code: branchId, dbName: branchId },
      });
      const earlier = new Date(Date.now() - 60_000);
      await tx.whatsAppTrigger.createMany({
        data: ["ORDER_PROCESSING", "ORDER_READY", "ORDER_CONFIRMED", "ORDER_DELIVERED"].map(
          (eventKey) => ({
            eventKey,
            branchId,
            enabled: eventKey === "ORDER_DELIVERED",
            updatedAt: earlier,
          })
        ),
      });
      const row = (eventType: string) => ({
        branchId,
        eventType,
        entityType: "order",
        customerId: randomUUID(),
        eventId: randomUUID(),
        entityId: randomUUID(),
        occurredAt: earlier,
      });
      await tx.whatsAppOutbox.createMany({
        data: [
          row("ORDER_PROCESSING"),
          row("ORDER_READY"),
          row("ORDER_DELIVERED"),
          row("ORDER_CONFIRMED"),
          row("ORDER_CANCELLED"),
          { ...row("ORDER_READY"), attempts: 1 },
          { ...row("ORDER_READY"), status: "processing", lockedAt: earlier },
          { ...row("ORDER_READY"), availableAt: new Date(Date.now() + 60_000) },
          { ...row("ORDER_READY"), createdAt: new Date(earlier.getTime() - 60_000) },
        ],
      });
      const linked = await tx.whatsAppOutbox.create({ data: row("ORDER_READY") });
      await tx.whatsAppMessage.create({
        data: { branchId, outboxId: linked.id, phoneE164: "test", idempotencyKey: randomUUID() },
      });
      await tx.$executeRaw`SET LOCAL TIME ZONE 'Asia/Kolkata'`;
      expect(await skipDisabledOrderEvents(tx)).toBe(2);
      expect(await skipDisabledOrderEvents(tx)).toBe(0);
      const skipped = await tx.whatsAppOutbox.findMany({
        where: { branchId, status: "completed", lastErrorClass: "trigger_disabled" },
        orderBy: { eventType: "asc" },
        select: { eventType: true },
      });
      expect(skipped).toEqual([{ eventType: "ORDER_PROCESSING" }, { eventType: "ORDER_READY" }]);
      expect((await tx.whatsAppOutbox.findUniqueOrThrow({ where: { id: linked.id } })).status).toBe(
        "pending"
      );
      throw rollback;
    })
  ).rejects.toBe(rollback);
});
