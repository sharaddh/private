import { createHash } from "node:crypto";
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

export async function getBillingUsage() {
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
