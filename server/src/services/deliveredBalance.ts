import type { Prisma } from "@prisma/client";

// Split orders can share one visit bill. Wait for every non-cancelled pair
// before treating an unassigned visit bill as delivered.
export function deliveredBalance(branchId: string): Prisma.BillWhereInput {
  const delivered = { branchId, status: "Delivered" };
  return {
    branchId,
    customer: { branchId },
    status: "Active",
    pendingAmount: { gt: 0 },
    AND: [
      {
        OR: [
          { order: delivered },
          {
            orderId: null,
            visit: {
              branchId,
              orders: {
                some: delivered,
                none: { status: { notIn: ["Delivered", "Cancelled"] } },
              },
            },
          },
        ],
      },
    ],
  };
}
