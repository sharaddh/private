import { beforeEach, expect, it, vi } from "vitest";
import { listBills } from "./bill.service";

const bills = vi.hoisted(() => ({ findMany: vi.fn(), count: vi.fn() }));
vi.mock("../db/prisma", () => ({ prisma: { bill: bills } }));
vi.mock("../utils/scope", () => ({ requireBranchId: () => "branch-A" }));

beforeEach(() => {
  vi.resetAllMocks();
  bills.findMany.mockResolvedValue([]);
  bills.count.mockResolvedValue(0);
});

it.each([
  ["paid", { status: "Active", pendingAmount: { lte: 0 } }],
  ["due", { status: "Active", pendingAmount: { gt: 0 } }],
  ["cancelled", { status: "Cancelled" }],
] as const)("keeps the %s filter and count scoped to the same branch", async (payment, filter) => {
  await listBills({ payment });
  const where = { branchId: "branch-A", ...filter };
  expect(bills.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }));
  expect(bills.count).toHaveBeenCalledWith({ where });
});
it("combines phone search, IST dates and paging with stable sorting", async () => {
  await listBills({
    search: "+91 90000 00000",
    startDate: "2026-12-01",
    endDate: "2026-12-01",
    page: "2",
    limit: "25",
    sort: "total",
  });
  const args = bills.findMany.mock.calls[0][0];
  expect(args).toMatchObject({
    skip: 25,
    take: 25,
    orderBy: [{ totalAmount: "desc" }, { id: "desc" }],
  });
  expect(args.where.OR).toContainEqual({
    customer: { mobile: { contains: "9000000000", mode: "insensitive" } },
  });
  expect(args.where.createdAt.gte.toISOString()).toBe("2026-11-30T18:30:00.000Z");
});
it("limits a deep link to the exact customer bill without a date cutoff", async () => {
  await listBills({ billId: "bill1", customerId: "c1" });
  expect(bills.findMany.mock.calls[0][0].where).toEqual({
    branchId: "branch-A",
    id: "bill1",
    customerId: "c1",
  });
});
