import { prisma, Prisma } from "../db/prisma";
import { requireBranchId } from "../utils/scope";
import {
  istDateKey,
  istStartOfDay,
  istEndOfDay,
  shiftDateKey,
  istStartOfMonth,
  istEndOfMonth,
  istDayOfWeek,
} from "../utils/date";

const RECENT_PREVIEW_LIMIT = 10;
const DASHBOARD_PREVIEW_LIMIT = 20;
const OPERATIONS_PREVIEW_LIMIT = 100;

const orderSelect = {
  id: true,
  branchId: true,
  customerId: true,
  visitId: true,
  frame: true,
  frameBrand: true,
  frameModel: true,
  frameColor: true,
  frameSize: true,
  framePrice: true,
  lens: true,
  lensBrand: true,
  lensType: true,
  lensIndex: true,
  lensPrice: true,
  coating: true,
  coatingPrice: true,
  accessories: true,
  quantity: true,
  forwardedCount: true,
  deliveryDate: true,
  actualDeliveryDate: true,
  status: true,
  labAssigned: true,
  labExpectedDate: true,
  labRemarks: true,
  reviewed: true,
  classification: true,
  rightLensStatus: true,
  leftLensStatus: true,
  createdAt: true,
  updatedAt: true,
  customer: { select: { name: true, mobile: true } },
} as const;

const prescriptionSelect = {
  id: true,
  branchId: true,
  customerId: true,
  visitId: true,
  rightEye: true,
  leftEye: true,
  pd: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const;

type DayCountRow = { _id: string; count: number };
type DayTotalRow = { _id: string; total: number };
type DailySalesRow = DayTotalRow & { count: number };
type ScalarStatsRow = {
  customerCount: number;
  newCustomersToday: number;
  orderCount: number;
  todayOrderCount: number;
  weekOrderCount: number;
  monthOrderCount: number;
  billCount: number;
  todayBillCount: number;
  weekBillCount: number;
  monthBillCount: number;
  pendingBillCount: number;
  paymentCount: number;
  inventoryCount: number;
  lowStockItems: number;
  deliveryCount: number;
  readyDeliveries: number;
  visitCount: number;
  todaySales: number;
  weekSales: number;
  monthSales: number;
  prevMonthSales: number;
  todayCollection: number;
};
const EMPTY_SCALARS: ScalarStatsRow = {
  customerCount: 0,
  newCustomersToday: 0,
  orderCount: 0,
  todayOrderCount: 0,
  weekOrderCount: 0,
  monthOrderCount: 0,
  billCount: 0,
  todayBillCount: 0,
  weekBillCount: 0,
  monthBillCount: 0,
  pendingBillCount: 0,
  paymentCount: 0,
  inventoryCount: 0,
  lowStockItems: 0,
  deliveryCount: 0,
  readyDeliveries: 0,
  visitCount: 0,
  todaySales: 0,
  weekSales: 0,
  monthSales: 0,
  prevMonthSales: 0,
  todayCollection: 0,
};
type PaymentModeGroup = {
  paymentMode: string;
  _sum: { amount: number | null };
  _count: number;
};

function getDayRange(date?: Date): { start: Date; end: Date } {
  const d = date || new Date();
  const key = istDateKey(d);
  return { start: istStartOfDay(key), end: istEndOfDay(key) };
}

function getWeekRange(): { start: Date; end: Date } {
  const now = new Date();
  const todayKey = istDateKey(now);
  const startKey = shiftDateKey(todayKey, -istDayOfWeek(now));
  return { start: istStartOfDay(startKey), end: istEndOfDay(todayKey) };
}

function getMonthRange(): { start: Date; end: Date } {
  const now = new Date();
  const todayKey = istDateKey(now);
  return { start: istStartOfMonth(todayKey), end: istEndOfDay(todayKey) };
}

function calcTrend(
  current: number,
  previous: number
): { value: number; direction: "up" | "down" | "flat" } {
  if (previous === 0)
    return { value: current > 0 ? 100 : 0, direction: current > 0 ? "up" : "flat" };
  const pct = ((current - previous) / previous) * 100;
  return {
    value: Math.round(Math.abs(pct)),
    direction: pct > 0 ? "up" : pct < 0 ? "down" : "flat",
  };
}

function translatePaymentMode(mode: string): string {
  const map: Record<string, string> = {
    नकद: "Cash",
    कार्ड: "Card",
    बैंक: "Bank Transfer",
    बीमा: "Insurance",
  };
  return map[mode] || mode;
}

function dailySalesRows(branchId: string, start: Date, end: Date) {
  return prisma.$queryRaw<DailySalesRow[]>(Prisma.sql`
    SELECT to_char((("created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS "_id",
           COALESCE(SUM("totalAmount"), 0) AS "total",
           COUNT(*)::int AS "count"
    FROM "bills"
    WHERE "branchId" = ${branchId}
      AND "created_at" >= ${start}
      AND "created_at" <= ${end}
      AND "status" = 'Active'
    GROUP BY 1
    ORDER BY 1 ASC
  `);
}

function dailyCollectionRows(branchId: string, start: Date, end: Date) {
  return prisma.$queryRaw<DayTotalRow[]>(Prisma.sql`
    SELECT to_char((("paymentDate" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS "_id",
           COALESCE(SUM("amount"), 0) AS "total"
    FROM "payments"
    WHERE "branchId" = ${branchId}
      AND "paymentDate" >= ${start}
      AND "paymentDate" <= ${end}
    GROUP BY 1
    ORDER BY 1 ASC
  `);
}

function scalarStatsRows(
  branchId: string,
  dayStart: Date,
  dayEnd: Date,
  weekStart: Date,
  weekEnd: Date,
  monthStart: Date,
  monthEnd: Date,
  prevMonthStart: Date,
  prevMonthEnd: Date
) {
  return prisma.$queryRaw<ScalarStatsRow[]>(Prisma.sql`
    SELECT
      (SELECT COUNT(*) FROM "customers" WHERE "branchId" = ${branchId})::int AS "customerCount",
      (SELECT COUNT(*) FROM "customers" WHERE "branchId" = ${branchId}
        AND "created_at" >= ${dayStart} AND "created_at" <= ${dayEnd})::int AS "newCustomersToday",
      (SELECT COUNT(*) FROM "orders" WHERE "branchId" = ${branchId})::int AS "orderCount",
      (SELECT COUNT(*) FROM "orders" WHERE "branchId" = ${branchId}
        AND "created_at" >= ${dayStart} AND "created_at" <= ${dayEnd})::int AS "todayOrderCount",
      (SELECT COUNT(*) FROM "orders" WHERE "branchId" = ${branchId}
        AND "created_at" >= ${weekStart} AND "created_at" <= ${weekEnd})::int AS "weekOrderCount",
      (SELECT COUNT(*) FROM "orders" WHERE "branchId" = ${branchId}
        AND "created_at" >= ${monthStart} AND "created_at" <= ${monthEnd})::int AS "monthOrderCount",
      (SELECT COUNT(*) FROM "bills" WHERE "branchId" = ${branchId} AND "status" = 'Active')::int AS "billCount",
      (SELECT COUNT(*) FROM "bills" WHERE "branchId" = ${branchId} AND "status" = 'Active'
        AND "created_at" >= ${dayStart} AND "created_at" <= ${dayEnd})::int AS "todayBillCount",
      (SELECT COUNT(*) FROM "bills" WHERE "branchId" = ${branchId} AND "status" = 'Active'
        AND "created_at" >= ${weekStart} AND "created_at" <= ${weekEnd})::int AS "weekBillCount",
      (SELECT COUNT(*) FROM "bills" WHERE "branchId" = ${branchId} AND "status" = 'Active'
        AND "created_at" >= ${monthStart} AND "created_at" <= ${monthEnd})::int AS "monthBillCount",
      (SELECT COUNT(*) FROM "bills" WHERE "branchId" = ${branchId} AND "status" = 'Active'
        AND "pendingAmount" > 0)::int AS "pendingBillCount",
      (SELECT COUNT(*) FROM "payments" WHERE "branchId" = ${branchId})::int AS "paymentCount",
      (SELECT COUNT(*) FROM "inventory" WHERE "branchId" = ${branchId})::int AS "inventoryCount",
      (SELECT COUNT(*) FROM "inventory" WHERE "branchId" = ${branchId}
        AND "quantity" <= 5)::int AS "lowStockItems",
      (SELECT COUNT(*) FROM "deliveries" WHERE "branchId" = ${branchId})::int AS "deliveryCount",
      (SELECT COUNT(*) FROM "deliveries" WHERE "branchId" = ${branchId}
        AND "status" = 'Ready')::int AS "readyDeliveries",
      (SELECT COUNT(*) FROM "visits" WHERE "branchId" = ${branchId})::int AS "visitCount",
      (SELECT COALESCE(SUM("totalAmount"), 0) FROM "bills" WHERE "branchId" = ${branchId}
        AND "status" = 'Active' AND "created_at" >= ${dayStart}
        AND "created_at" <= ${dayEnd})::double precision AS "todaySales",
      (SELECT COALESCE(SUM("totalAmount"), 0) FROM "bills" WHERE "branchId" = ${branchId}
        AND "status" = 'Active' AND "created_at" >= ${weekStart}
        AND "created_at" <= ${weekEnd})::double precision AS "weekSales",
      (SELECT COALESCE(SUM("totalAmount"), 0) FROM "bills" WHERE "branchId" = ${branchId}
        AND "status" = 'Active' AND "created_at" >= ${monthStart}
        AND "created_at" <= ${monthEnd})::double precision AS "monthSales",
      (SELECT COALESCE(SUM("totalAmount"), 0) FROM "bills" WHERE "branchId" = ${branchId}
        AND "status" = 'Active' AND "created_at" >= ${prevMonthStart}
        AND "created_at" <= ${prevMonthEnd})::double precision AS "prevMonthSales",
      (SELECT COALESCE(SUM("amount"), 0) FROM "payments" WHERE "branchId" = ${branchId}
        AND "paymentDate" >= ${dayStart} AND "paymentDate" <= ${dayEnd})::double precision AS "todayCollection"
  `);
}

function weeklyOrderTrendRows(branchId: string, start: Date, end: Date) {
  return prisma.$queryRaw<DayCountRow[]>(Prisma.sql`
    SELECT to_char((("created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS "_id",
           COUNT(*)::int AS "count"
    FROM "orders"
    WHERE "branchId" = ${branchId}
      AND "created_at" >= ${start}
      AND "created_at" <= ${end}
    GROUP BY 1
    ORDER BY 1 ASC
  `);
}

function paymentModeSplitRows(branchId: string, start: Date, end: Date) {
  return prisma.payment.groupBy({
    by: ["paymentMode"],
    where: { branchId, paymentDate: { gte: start, lte: end } },
    _sum: { amount: true },
    _count: true,
  });
}

function mapPaymentModeSplit(rows: PaymentModeGroup[]) {
  const grouped = new Map<string, { total: number; count: number }>();
  for (const row of rows) {
    const mode = translatePaymentMode(row.paymentMode);
    const existing = grouped.get(mode) || { total: 0, count: 0 };
    existing.total += row._sum.amount || 0;
    existing.count += row._count;
    grouped.set(mode, existing);
  }
  return Array.from(grouped.entries())
    .map(([mode, data]) => ({ mode, total: data.total, count: data.count }))
    .sort((a, b) => b.total - a.total);
}

export async function getStats() {
  const branchId = requireBranchId();
  const { start: dayStart, end: dayEnd } = getDayRange();
  const { start: weekStart, end: weekEnd } = getWeekRange();
  const { start: monthStart, end: monthEnd } = getMonthRange();

  const thirtyDaysAgoKey = shiftDateKey(istDateKey(dayStart), -29);
  const thirtyDaysAgo = istStartOfDay(thirtyDaysAgoKey);

  const prevMonthStart = istStartOfMonth(shiftDateKey(istDateKey(monthStart), -1));
  const prevMonthEnd = istEndOfMonth(istDateKey(monthStart));

  const [
    scalarRows,
    pendingBills,
    recentOrders,
    todayDeliveries,
    pendingDeliveries,
    dailySalesAgg,
    paymentsForModeSplit,
    orderStatusCounts,
    todayDeliveredOrders,
    incompleteOrders,
    weeklyOrderTrend,
    dailyCollectionAgg,
    inventoryForCategories,
    paymentsForTodayModeSplit,
  ] = await Promise.all([
    scalarStatsRows(
      branchId,
      dayStart,
      dayEnd,
      weekStart,
      weekEnd,
      monthStart,
      monthEnd,
      prevMonthStart,
      prevMonthEnd
    ),
    prisma.bill.findMany({
      where: { branchId, status: "Active", pendingAmount: { gt: 0 } },
      orderBy: { createdAt: "desc" },
      take: DASHBOARD_PREVIEW_LIMIT,
      select: {
        id: true,
        pendingAmount: true,
        customer: { select: { name: true, mobile: true } },
      },
    }),
    prisma.order.findMany({
      where: { branchId, createdAt: { gte: dayStart, lte: dayEnd } },
      orderBy: { createdAt: "desc" },
      take: RECENT_PREVIEW_LIMIT,
      select: orderSelect,
    }),
    prisma.order.findMany({
      where: { branchId, status: "Ready", deliveryDate: { gte: dayStart, lte: dayEnd } },
      orderBy: [{ deliveryDate: "asc" }, { createdAt: "desc" }],
      take: RECENT_PREVIEW_LIMIT,
      select: orderSelect,
    }),
    prisma.order.findMany({
      where: { branchId, status: { notIn: ["Delivered", "Cancelled"] } },
      orderBy: { createdAt: "desc" },
      take: OPERATIONS_PREVIEW_LIMIT,
      select: orderSelect,
    }),
    dailySalesRows(branchId, thirtyDaysAgo, dayEnd),
    paymentModeSplitRows(branchId, monthStart, monthEnd),
    prisma.order.groupBy({ by: ["status"], where: { branchId }, _count: true }),
    prisma.order.findMany({
      where: { branchId, status: "Delivered", actualDeliveryDate: { gte: dayStart, lte: dayEnd } },
      orderBy: { actualDeliveryDate: "desc" },
      take: DASHBOARD_PREVIEW_LIMIT,
      select: orderSelect,
    }),
    prisma.order.findMany({
      where: { branchId, status: "Draft" },
      orderBy: { createdAt: "desc" },
      take: DASHBOARD_PREVIEW_LIMIT,
      select: orderSelect,
    }),
    weeklyOrderTrendRows(branchId, thirtyDaysAgo, dayEnd),
    dailyCollectionRows(branchId, thirtyDaysAgo, dayEnd),
    prisma.inventory.groupBy({
      by: ["category"],
      where: { branchId },
      _count: true,
    }),
    paymentModeSplitRows(branchId, dayStart, dayEnd),
  ]);

  const scalars = scalarRows[0] ?? EMPTY_SCALARS;
  const customerCount = scalars.customerCount;
  const orderCount = scalars.orderCount;
  const billCount = scalars.billCount;
  const paymentCount = scalars.paymentCount;
  const inventoryCount = scalars.inventoryCount;
  const deliveryCount = scalars.deliveryCount;
  const visitCount = scalars.visitCount;
  const readyDeliveries = scalars.readyDeliveries;
  const newCustomersToday = scalars.newCustomersToday;
  const lowStockItems = scalars.lowStockItems;
  const pendingBillCount = scalars.pendingBillCount;
  const todayOrderCount = scalars.todayOrderCount;
  const weekOrderCount = scalars.weekOrderCount;
  const monthOrderCount = scalars.monthOrderCount;
  const todayBillCount = scalars.todayBillCount;
  const weekBillCount = scalars.weekBillCount;
  const monthBillCount = scalars.monthBillCount;
  const todaySales = scalars.todaySales;
  const todayCollection = scalars.todayCollection;
  const weekSales = scalars.weekSales;
  const monthSales = scalars.monthSales;
  const prevMonthSales = scalars.prevMonthSales;

  const displayedVisitIds = Array.from(
    new Set(
      [...recentOrders, ...incompleteOrders]
        .map((order) => order.visitId)
        .filter((visitId): visitId is string => Boolean(visitId))
    )
  );
  const displayedPrescriptions =
    displayedVisitIds.length > 0
      ? await prisma.prescription.findMany({
          where: { branchId, visitId: { in: displayedVisitIds } },
          select: prescriptionSelect,
          take: displayedVisitIds.length,
        })
      : [];
  const rxMap = new Map(displayedPrescriptions.map((p) => [p.visitId!, p]));
  const recentOrdersWithRx = recentOrders.map((order) => ({
    ...order,
    prescription: order.visitId ? rxMap.get(order.visitId) || null : null,
  }));
  const incompleteOrdersWithRx = incompleteOrders.map((order) => ({
    ...order,
    prescription: order.visitId ? rxMap.get(order.visitId) || null : null,
  }));

  const salesTrendObj = calcTrend(monthSales, prevMonthSales);
  const salesTrend =
    salesTrendObj.direction === "flat"
      ? "0"
      : `${salesTrendObj.direction === "up" ? "" : "-"}${salesTrendObj.value}`;

  const mappedOrderStatusCounts = orderStatusCounts.map((d: any) => ({
    status: d.status,
    count: d._count,
  }));

  const categoryBreakdown = (
    inventoryForCategories as unknown as Array<{ category: string; _count: number }>
  )
    .map((row) => ({ category: row.category, count: row._count, totalValue: 0 }))
    .sort((a, b) => b.count - a.count);

  const mappedDailySales = dailySalesAgg
    .slice()
    .sort((a, b) => a._id.localeCompare(b._id))
    .map((d) => ({ date: d._id, total: d.total }));
  const mappedDailyCollections = dailyCollectionAgg
    .slice()
    .sort((a, b) => a._id.localeCompare(b._id))
    .map((d) => ({ date: d._id, total: d.total }));
  const mappedWeeklyOrderTrend = weeklyOrderTrend
    .slice()
    .sort((a, b) => a._id.localeCompare(b._id))
    .map((d) => ({ date: d._id, count: d.count }));
  const mappedCategoryBreakdown = categoryBreakdown.map(
    (d: { category: string; count: number; totalValue: number }) => ({
      category: d.category,
      count: d.count,
      totalValue: d.totalValue,
    })
  );

  return {
    counts: {
      customers: customerCount,
      orders: orderCount,
      bills: billCount,
      payments: paymentCount,
      inventory: inventoryCount,
      deliveries: deliveryCount,
      visits: visitCount,
    },
    todaySales,
    todayCollection,
    weekSales,
    monthSales,
    readyDeliveries,
    newCustomersToday,
    lowStock: lowStockItems,
    pendingPayments: pendingBillCount,
    recentOrders: recentOrdersWithRx,
    todayDeliveries,
    pendingDeliveries,
    pendingBills,
    incompleteOrders: incompleteOrdersWithRx,
    dailySales: mappedDailySales,
    paymentModeSplit: mapPaymentModeSplit(paymentsForModeSplit),
    orderStatusCounts: mappedOrderStatusCounts,
    salesTrend,
    todayDeliveredOrders,
    todayOrders: todayOrderCount,
    weekOrders: weekOrderCount,
    monthOrders: monthOrderCount,
    todayBills: todayBillCount,
    weekBills: weekBillCount,
    monthBills: monthBillCount,
    dailyCollections: mappedDailyCollections,
    weeklyOrderTrend: mappedWeeklyOrderTrend,
    categoryBreakdown: mappedCategoryBreakdown,
    todayPaymentModeSplit: mapPaymentModeSplit(paymentsForTodayModeSplit),
  };
}
