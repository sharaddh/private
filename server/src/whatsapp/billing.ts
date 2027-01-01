import { createHash } from "node:crypto";
import { prisma } from "../db/prisma";
import { utcTimestamp } from "../db/utcTimestamp";
import { z } from "zod";
import { AppError } from "../middleware/errorHandler";
import { getWhatsAppConfig } from "./config";

const analytics = z.object({
  currency: z.string().regex(/^[A-Z]{3}$/),
  pricing_analytics: z
    .object({
      data: z.array(
        z.object({
          data_points: z.array(
            z.object({
              end: z.number().int().positive(),
              volume: z.number().int().nonnegative(),
              cost: z.number().nonnegative(),
              country: z.string(),
              pricing_category: z.string(),
            })
          ),
        })
      ),
      paging: z.object({ next: z.string().optional() }).optional(),
    })
    .optional(),
});

// Keep money in millionths of the billing currency. A unit rate may be
// smaller than a paisa. Never treat a zero-cost delivery as a paid message.
export function summarizeUsage(payload: unknown) {
  const result = analytics.safeParse(payload);
  if (!result.success || result.data.pricing_analytics?.paging?.next) {
    throw new AppError(502, "Meta returned an incomplete pricing report. Check Billing Hub.");
  }
  const { currency, pricing_analytics: report } = result.data;
  const days = new Map<number, number>();
  const india = {
    utility: { paid: 0, costMicros: 0 },
    marketing: { paid: 0, costMicros: 0 },
  };
  let volume = 0;
  let costMicros = 0;
  for (const group of report?.data ?? []) {
    for (const point of group.data_points) {
      const cost = Math.round(point.cost * 1_000_000);
      volume += point.volume;
      costMicros += cost;
      days.set(point.end, (days.get(point.end) ?? 0) + cost);
      if (point.country !== "IN" || !cost || !point.volume) continue;
      const rate =
        point.pricing_category === "UTILITY"
          ? india.utility
          : point.pricing_category === "MARKETING"
            ? india.marketing
            : null;
      if (rate) {
        rate.paid += point.volume;
        rate.costMicros += cost;
      }
    }
  }
  return {
    currency,
    volume,
    costMicros,
    india,
    days: Array.from(days, ([end, costMicros]) => ({ end, costMicros })),
  };
}

async function getAccountRates() {
  const cfg = getWhatsAppConfig();
  if (
    cfg.provider !== "meta" ||
    !cfg.accessToken ||
    !/^\d+$/.test(cfg.wabaId) ||
    !/^v\d+\.\d+$/.test(cfg.graphApiVersion)
  ) {
    throw new AppError(503, "Connect a Meta WhatsApp account to see pricing analytics.");
  }
  const asOf = Math.floor(Date.now() / 1000);
  const start = asOf - 30 * 86400;
  const url = new URL(`https://graph.facebook.com/${cfg.graphApiVersion}/${cfg.wabaId}`);
  url.searchParams.set(
    "fields",
    `currency,pricing_analytics.start(${start}).end(${asOf}).granularity(DAILY).dimensions(["PRICING_CATEGORY","COUNTRY","PRICING_TYPE"])`
  );
  let payload: unknown;
  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${cfg.accessToken}` },
      signal: AbortSignal.timeout(10000),
      redirect: "error",
    });
    if (!response.ok) throw new Error();
    payload = await response.json();
  } catch {
    throw new AppError(
      502,
      "Meta pricing is unavailable. Retry or check your account in Billing Hub."
    );
  }
  const accountKey = createHash("sha256").update(cfg.wabaId).digest("hex").slice(0, 16);
  return { ...summarizeUsage(payload), accountKey, start, asOf };
}

// Meta reports account totals. Return only shared unit prices and local
// activity. Never attribute the account's volumes or charges to one branch.
export async function getBillingUsage(branchId: string) {
  const { currency, accountKey, start, asOf, india } = await getAccountRates();
  const rate = ({ paid, costMicros }: typeof india.utility) =>
    paid ? Math.round(costMicros / paid) : 0;
  const rates = { utility: rate(india.utility), marketing: rate(india.marketing) };
  const rows = await prisma.$queryRaw<
    { end: number; volume: number; utility: number; marketing: number }[]
  >`
    SELECT EXTRACT(EPOCH FROM date_trunc('day', "deliveredAt" + interval '330 minutes')
      + interval '1 day' - interval '330 minutes')::float8 AS "end",
      count(*)::int AS volume,
      count(*) FILTER (WHERE category='utility' AND "phoneE164" LIKE '+91%')::int AS utility,
      count(*) FILTER (WHERE category='marketing' AND "phoneE164" LIKE '+91%')::int AS marketing
    FROM whatsapp_messages WHERE "branchId"=${branchId} AND direction='outbound'
      AND "deliveredAt" >= ${utcTimestamp(new Date(start * 1000))}
      AND "deliveredAt" <= ${utcTimestamp(new Date(asOf * 1000))}
    GROUP BY 1 ORDER BY 1
  `;
  const days = rows.map((row) => ({
    end: row.end,
    costMicros: row.utility * rates.utility + row.marketing * rates.marketing,
  }));
  const volume = rows.reduce((n, row) => n + row.volume, 0);
  const priced = rows.reduce(
    (n, row) => n + (rates.utility ? row.utility : 0) + (rates.marketing ? row.marketing : 0),
    0
  );
  return {
    branchId,
    currency,
    accountKey,
    start,
    asOf,
    volume,
    priced,
    days,
    costMicros: days.reduce((n, row) => n + row.costMicros, 0),
    india: {
      utility: { paid: rates.utility ? 1 : 0, costMicros: rates.utility },
      marketing: { paid: rates.marketing ? 1 : 0, costMicros: rates.marketing },
    },
  };
}
