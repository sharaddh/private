import { Prisma } from "@prisma/client";
import { prisma } from "../db/prisma";
import { utcTimestamp } from "../db/utcTimestamp";
import { istStartOfToday } from "../utils/date";
import { maskPhone } from "./phone";
import { getEventDefinition, WHATSAPP_EVENTS } from "./types";

const unsent = Prisma.sql`
  (o.status IN ('pending','processing','failed') OR (o.status = 'completed' AND o."lastError" LIKE 'Skipped:%'))
  AND NOT EXISTS (SELECT 1 FROM whatsapp_messages m WHERE m."outboxId" = o."_id" AND m."branchId" = o."branchId")
`;

export const outboxPrefix = "outbox-";
const reasons: Record<string, string> = {
  transactional_consent_missing:
    "No checkout permission was recorded for this number when the event was processed.",
  marketing_consent_missing: "No WhatsApp marketing consent recorded.",
  reminder_inactive: "The bill was settled or the reminder rule changed.",
  opted_out: "The customer opted out of WhatsApp messages.",
  invalid_phone: "The customer has no valid WhatsApp number.",
  customer_not_found: "Customer unavailable in this branch.",
  trigger_disabled: "Automation was turned off for this event.",
  sending_disabled: "WhatsApp sending was turned off.",
};

export async function unsentLogs(branchId: string, ids: string[]) {
  if (!ids.length) return [];
  const rows = await prisma.whatsAppOutbox.findMany({
    where: {
      branchId,
      id: { in: ids },
      OR: [
        { status: { in: ["pending", "processing"] } },
        {
          messages: { none: { branchId } },
          OR: [
            { status: "failed" },
            { status: "completed", lastError: { startsWith: "Skipped:" } },
          ],
        },
      ],
    },
    select: {
      id: true,
      branchId: true,
      customerId: true,
      status: true,
      createdAt: true,
      eventType: true,
      entityType: true,
      entityId: true,
      attempts: true,
      availableAt: true,
      lastError: true,
      lastErrorClass: true,
    },
  });
  const customers = await prisma.customer.findMany({
    where: { branchId, id: { in: rows.map((row) => row.customerId) } },
    select: { id: true, name: true, customerId: true, mobile: true },
  });
  const byId = new Map(customers.map((customer) => [customer.id, customer]));
  return rows.map(({ id, customerId, status, createdAt, ...event }) => {
    const person = byId.get(customerId);
    if (status === "pending" || status === "processing") {
      return {
        id: outboxPrefix + id,
        branchId,
        customerId,
        createdAt,
        status,
        customer: person
          ? { id: person.id, name: person.name, customerId: person.customerId }
          : null,
        phoneMasked: maskPhone(person?.mobile),
        contentPreview: getEventDefinition(event.eventType)?.description || event.eventType,
        category: getEventDefinition(event.eventType)?.category || "utility",
        outbox: {
          eventType: event.eventType,
          entityType: event.entityType,
          entityId: event.entityId,
          attempts: event.attempts,
          availableAt: event.availableAt,
        },
      };
    }
    const reason = event.lastError?.replace(/^Skipped:\s*/, "");
    const definition = getEventDefinition(event.eventType);
    const code = event.lastErrorClass === "recipient_ineligible" ? reason : event.lastErrorClass;
    return {
      id: outboxPrefix + id,
      branchId,
      customerId,
      createdAt,
      customer: person ? { id: person.id, name: person.name, customerId: person.customerId } : null,
      phoneMasked: maskPhone(person?.mobile),
      status: status === "failed" ? "failed" : "skipped",
      contentPreview: definition?.description || event.eventType,
      category: definition?.category || "utility",
      errorCode: code,
      errorMessageSafe: reasons[code || ""] || reason || "Message was not submitted.",
      outbox: event,
    };
  });
}

interface LogQuery {
  search?: string;
  status?: string;
  category?: string;
  eventType?: string;
  from?: string;
  to?: string;
  sort?: string;
  order?: string;
}

// Page the two sources together before loading message details. A skip has no
// provider message and must never create a fake delivery or a retryable job.
export async function logPage(branchId: string, query: LogQuery, page: number, limit: number) {
  const search = query.search?.trim();
  const pattern = "%" + (search || "").replace(/[\\%_]/g, "\\$&") + "%";
  const phone =
    search && /^[+0-9 ()-]+$/.test(search)
      ? search.replace(/\D/g, "").replace(/^91(?=\d{10}$)/, "")
      : "";
  const mobilePattern = phone ? "%" + phone + "%" : pattern;
  const marketing = WHATSAPP_EVENTS.filter((e) => e.category === "marketing").map((e) => e.key);
  const predicates: Prisma.Sql[] = [Prisma.sql`TRUE`];
  const today = utcTimestamp(istStartOfToday());
  const activity =
    query.status === "submitted_today"
      ? Prisma.sql`AND m.direction='outbound' AND m."providerMessageId" IS NOT NULL AND m."submittedAt">=${today}`
      : query.status === "delivered_today"
        ? Prisma.sql`AND m.direction='outbound' AND m."deliveredAt">=${today}`
        : query.status === "failed_today"
          ? Prisma.sql`AND m.direction='outbound' AND m."failedAt">=${today}`
          : null;
  const queue = query.status === "queued";
  if (query.status && !activity && !queue) predicates.push(Prisma.sql`l.status = ${query.status}`);
  if (query.category) predicates.push(Prisma.sql`l.category = ${query.category}`);
  if (query.eventType) predicates.push(Prisma.sql`l.event = ${query.eventType}`);
  if (query.from)
    predicates.push(Prisma.sql`l.created_at >= ${utcTimestamp(new Date(query.from))}`);
  if (query.to) predicates.push(Prisma.sql`l.created_at <= ${utcTimestamp(new Date(query.to))}`);
  if (search)
    predicates.push(Prisma.sql`(
    l.provider_id ILIKE ${pattern} OR l.template ILIKE ${pattern} OR l.event ILIKE ${pattern}
    OR l.entity = ${search} OR EXISTS (
      SELECT 1 FROM customers c WHERE c."_id" = l.customer AND c."branchId" = ${branchId}
      AND (c.name ILIKE ${pattern} OR c.mobile LIKE ${mobilePattern})
    ) OR EXISTS (
      SELECT 1 FROM bills b WHERE b."_id" = l.entity AND b."branchId" = ${branchId}
      AND b."billNumber" ILIKE ${pattern}
    )
  )`);
  const sort = query.sort === "status" ? Prisma.sql`status` : Prisma.sql`created_at`;
  const direction = query.order === "asc" ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const keys = await prisma.$queryRaw<{ id: string | null; total: number }[]>`
    WITH entries AS (
      SELECT m."_id" AS id, m.status, m.created_at, m.category, m."customerId" AS customer,
        m."providerMessageId" AS provider_id, m."templateName" AS template, o."eventType" AS event, o."entityId" AS entity
      FROM whatsapp_messages m LEFT JOIN whatsapp_outbox o ON o."_id" = m."outboxId" AND o."branchId" = m."branchId"
      WHERE m."branchId" = ${branchId} ${queue ? Prisma.sql`AND FALSE` : (activity ?? Prisma.empty)}
      UNION ALL
      SELECT ${outboxPrefix} || o."_id", CASE WHEN o.status = 'completed' THEN 'skipped' ELSE o.status END,
        o.created_at, CASE WHEN o."eventType" IN (${Prisma.join(marketing)}) THEN 'marketing' ELSE 'utility' END,
        o."customerId", NULL, NULL, o."eventType", o."entityId"
      FROM whatsapp_outbox o WHERE o."branchId" = ${branchId} AND ${activity ? Prisma.sql`FALSE` : queue ? Prisma.sql`o.status IN ('pending','processing')` : unsent}
    ), filtered AS (
      SELECT l.id, l.status, l.created_at FROM entries l WHERE ${Prisma.join(predicates, " AND ")}
    )
    SELECT items.id, counts.total FROM (SELECT count(*)::int AS total FROM filtered) counts
    LEFT JOIN (SELECT * FROM filtered ORDER BY ${sort} ${direction}, id LIMIT ${limit} OFFSET ${(page - 1) * limit}) items ON TRUE
    ORDER BY ${sort} ${direction}, id
  `;
  const ids = keys.flatMap((k) => (k.id ? [k.id] : []));
  const messageIds = ids.filter((id) => !id.startsWith(outboxPrefix));
  const outboxIds = ids
    .filter((id) => id.startsWith(outboxPrefix))
    .map((id) => id.slice(outboxPrefix.length));
  const [messages, skipped] = await Promise.all([
    messageIds.length
      ? prisma.whatsAppMessage.findMany({
          where: { branchId, id: { in: messageIds } },
          include: {
            customer: { select: { id: true, name: true, customerId: true } },
            campaign: { select: { id: true, name: true, status: true } },
            outbox: {
              select: { eventType: true, entityType: true, entityId: true, lastErrorClass: true },
            },
          },
        })
      : [],
    unsentLogs(branchId, outboxIds),
  ]);
  const safe = messages.map((row) => ({
    ...row,
    idempotencyKey: undefined,
    phoneE164: undefined,
    phoneMasked: maskPhone(row.phoneE164),
  }));
  const byId = new Map([...safe, ...skipped].map((row) => [row.id, row]));
  const total = keys[0]?.total ?? 0;
  return {
    data: ids.map((id) => byId.get(id)).filter(Boolean),
    total,
    page,
    pages: Math.ceil(total / limit),
  };
}
