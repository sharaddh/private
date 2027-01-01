import { afterEach, expect, it, vi } from "vitest";
import { getBillingUsage, summarizeUsage } from "./billing";

const query = vi.hoisted(() => vi.fn());
vi.mock("../db/prisma", async () => ({
  Prisma: (await import("@prisma/client")).Prisma,
  prisma: { $queryRaw: query },
}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const point = { end: 500, volume: 3, cost: 0.345, country: "IN", pricing_category: "UTILITY" };
const report = {
  currency: "INR",
  pricing_analytics: {
    data: [
      {
        data_points: [
          point,
          { ...point, volume: 7, cost: 0 },
          { ...point, volume: 1, cost: 1, country: "GB" },
          { ...point, end: 600, volume: 2, cost: 1.6, pricing_category: "MARKETING" },
        ],
      },
    ],
  },
};

it("separates all-account spend from paid India rates", () => {
  expect(summarizeUsage(report)).toMatchObject({
    volume: 13,
    costMicros: 2945000,
    india: {
      utility: { paid: 3, costMicros: 345000 },
      marketing: { paid: 2, costMicros: 1600000 },
    },
    days: [
      { end: 500, costMicros: 1345000 },
      { end: 600, costMicros: 1600000 },
    ],
  });
});
it("handles empty analytics and rejects malformed or partial reports", () => {
  expect(summarizeUsage({ currency: "INR" })).toMatchObject({ volume: 0, costMicros: 0, days: [] });
  expect(() => summarizeUsage({ currency: "INR", pricing_analytics: { data: [{}] } })).toThrow(
    /incomplete/
  );
  expect(() =>
    summarizeUsage({ currency: "INR", pricing_analytics: { data: [], paging: { next: "url" } } })
  ).toThrow(/incomplete/);
});
function configure() {
  vi.stubEnv("WHATSAPP_PROVIDER", "meta");
  vi.stubEnv("META_WABA_ID", "1234567890");
  vi.stubEnv("META_ACCESS_TOKEN", "test-only-token");
}
it("uses an authenticated GET without exposing credentials or raw provider data", async () => {
  configure();
  const request = vi.fn().mockResolvedValue(Response.json({ ...report, id: "1234567890" }));
  vi.stubGlobal("fetch", request);
  query.mockResolvedValueOnce([{ end: 500, volume: 2, utility: 1, marketing: 0 }]);
  const result = await getBillingUsage("test-branch");
  expect(result).toMatchObject({
    branchId: "test-branch",
    volume: 2,
    priced: 1,
    costMicros: 115000,
    days: [{ end: 500, costMicros: 115000 }],
    india: { utility: { paid: 1, costMicros: 115000 } },
  });
  expect(query.mock.calls[0]).toContain("test-branch");
  const [url, init] = request.mock.calls[0];
  expect(url.hostname).toBe("graph.facebook.com");
  expect(url.searchParams.get("fields")).toContain("pricing_analytics");
  expect(url.href).not.toContain("test-only-token");
  expect(init.method ?? "GET").toBe("GET");
  expect(init.headers.Authorization).toBe("Bearer test-only-token");
  expect(JSON.stringify(result)).not.toMatch(/1234567890|test-only-token|data_points/);
});
it("never turns Meta errors into a zero balance", async () => {
  configure();
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(Response.json({ error: "private" }, { status: 403 }))
  );
  await expect(getBillingUsage("test-branch")).rejects.toThrow("Meta pricing is unavailable");
});
