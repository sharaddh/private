import { describe, it, expect, vi } from "vitest";
import { unsentLogs } from "./messageLogs";
const mocks = vi.hoisted(() => ({ outbox: vi.fn(), customers: vi.fn() }));
vi.mock("../db/prisma", async () => ({
  Prisma: (await import("@prisma/client")).Prisma,
  prisma: { whatsAppOutbox: { findMany: mocks.outbox }, customer: { findMany: mocks.customers } },
}));
describe("WhatsApp queue history", () => {
  it("keeps queued and processing events distinct and masks contact and internal errors", async () => {
    const availableAt = new Date("2027-01-02T12:00:00Z");
    mocks.outbox.mockResolvedValue(
      ["pending", "processing", "completed", "failed"].map((status) => ({
        id: status,
        status,
        branchId: "branch",
        customerId: "cust",
        eventType: "ORDER_CONFIRMED",
        attempts: 2,
        availableAt,
        lastError: status === "completed" ? "Skipped: opted_out" : "test private detail",
      }))
    );
    mocks.customers.mockResolvedValue([{ id: "cust", name: "Test", mobile: "9000000000" }]);
    const rows = await unsentLogs("branch", ["pending", "processing", "completed", "failed"]);
    expect(rows.map((r) => r.status)).toEqual(["pending", "processing", "skipped", "failed"]);
    expect(rows[0].outbox).toMatchObject({ attempts: 2, availableAt });
    expect(JSON.stringify(rows.slice(0, 2))).not.toContain("test private detail");
    expect(JSON.stringify(rows)).not.toContain("9000000000");
    expect(mocks.outbox).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ branchId: "branch" }) })
    );
  });
});
