import { deliveredBalance } from "./deliveredBalance";
import { utcTimestamp } from "../db/utcTimestamp";
import { prisma, Prisma } from "../db/prisma";
import { requireBranchId } from "../utils/scope";
import {
  istDateKey,
  istStartOfDay,
  istEndOfDay,
  shiftDateKey,
  istStartOfMonth,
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
  pendingAmount: number;
  overdue: number;
  dueToday: number;
  deliveredToday: number;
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
  pendingAmount: 0,
  overdue: 0,
  dueToday: 0,
  deliveredToday: 0,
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
  const startKey = shiftDateKey(todayKey, -((istDayOfWeek(now) + 6) % 7));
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
      AND "created_at" >= ${utcTimestamp(start)}
      AND "created_at" <= ${utcTimestamp(end)}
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
      AND "paymentDate" >= ${utcTimestamp(start)}
      AND "paymentDate" <= ${utcTimestamp(end)}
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
    SELECT customer_stats.*,order_stats.*,bill_stats.*,inventory_stats.*,delivery_stats.*,
      (SELECT COUNT(*) FROM "payments" WHERE "branchId" = ${branchId})::int AS "paymentCount",
      (SELECT COUNT(*) FROM "visits" WHERE "branchId" = ${branchId})::int AS "visitCount",
      (SELECT COALESCE(SUM("amount"), 0) FROM "payments" WHERE "branchId" = ${branchId}
        AND "paymentDate" BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::float8 AS "todayCollection"
    FROM (
      SELECT COUNT(*)::int AS "customerCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::int AS "newCustomersToday"
      FROM customers WHERE "branchId" = ${branchId}
    ) customer_stats
    CROSS JOIN (
      SELECT COUNT(*)::int AS "orderCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::int AS "todayOrderCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(weekStart)} AND ${utcTimestamp(weekEnd)})::int AS "weekOrderCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(monthStart)} AND ${utcTimestamp(monthEnd)})::int AS "monthOrderCount",
        COUNT(*) FILTER(WHERE status IN ('Draft','Ordered','In Lab','Ready') AND "deliveryDate" < ${utcTimestamp(dayStart)})::int AS "overdue",
        COUNT(*) FILTER(WHERE status='Ready' AND "deliveryDate" BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::int AS "dueToday",
        COUNT(*) FILTER(WHERE status='Delivered' AND "actualDeliveryDate" BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::int AS "deliveredToday"
      FROM orders WHERE "branchId" = ${branchId}
    ) order_stats
    CROSS JOIN (
      SELECT COUNT(*)::int AS "billCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)})::int AS "todayBillCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(weekStart)} AND ${utcTimestamp(weekEnd)})::int AS "weekBillCount",
        COUNT(*) FILTER(WHERE created_at BETWEEN ${utcTimestamp(monthStart)} AND ${utcTimestamp(monthEnd)})::int AS "monthBillCount",
        COUNT(*) FILTER(WHERE "pendingAmount">0)::int AS "pendingBillCount",
        COALESCE(SUM("pendingAmount") FILTER(WHERE "pendingAmount">0),0) AS "pendingAmount",
        COALESCE(SUM("totalAmount") FILTER(WHERE created_at BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)}),0) AS "todaySales",
        COALESCE(SUM("totalAmount") FILTER(WHERE created_at BETWEEN ${utcTimestamp(weekStart)} AND ${utcTimestamp(weekEnd)}),0) AS "weekSales",
        COALESCE(SUM("totalAmount") FILTER(WHERE created_at BETWEEN ${utcTimestamp(monthStart)} AND ${utcTimestamp(monthEnd)}),0) AS "monthSales",
        COALESCE(SUM("totalAmount") FILTER(WHERE created_at BETWEEN ${utcTimestamp(prevMonthStart)} AND ${utcTimestamp(prevMonthEnd)}),0) AS "prevMonthSales"
      FROM bills WHERE "branchId" = ${branchId} AND status='Active'
    ) bill_stats
    CROSS JOIN (
      SELECT COUNT(*)::int AS "inventoryCount", COUNT(*) FILTER(WHERE quantity<=5)::int AS "lowStockItems"
      FROM inventory WHERE "branchId" = ${branchId}
    ) inventory_stats
    CROSS JOIN (
      SELECT COUNT(*)::int AS "deliveryCount", COUNT(*) FILTER(WHERE status='Ready')::int AS "readyDeliveries"
      FROM deliveries WHERE "branchId" = ${branchId}
    ) delivery_stats
  `);
}

function weeklyOrderTrendRows(branchId: string, start: Date, end: Date) {
  return prisma.$queryRaw<DayCountRow[]>(Prisma.sql`
    SELECT to_char((("created_at" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM-DD') AS "_id",
           COUNT(*)::int AS "count"
    FROM "orders"
    WHERE "branchId" = ${branchId}
      AND "created_at" >= ${utcTimestamp(start)}
      AND "created_at" <= ${utcTimestamp(end)}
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

type PreviewOrder = Pick<
  Prisma.OrderGetPayload<{ select: typeof orderSelect }>,
  | "id"
  | "customerId"
  | "visitId"
  | "status"
  | "deliveryDate"
  | "createdAt"
  | "frameBrand"
  | "lensBrand"
  | "lensType"
  | "lensIndex"
  | "rightLensStatus"
  | "leftLensStatus"
  | "customer"
>;
type PreviewLists = Record<
  | "recentOrders"
  | "todayDeliveries"
  | "pendingDeliveries"
  | "todayDeliveredOrders"
  | "incompleteOrders",
  PreviewOrder[]
>;

// Bound each tab independently before fetching customer details. An order can
// legitimately appear in more than one tab, including today's and pending.
async function summaryOrders(branchId: string, dayStart: Date, dayEnd: Date, desk = false) {
  const previewLimit = desk ? 5 : RECENT_PREVIEW_LIMIT;
  const today = Prisma.sql`BETWEEN ${utcTimestamp(dayStart)} AND ${utcTimestamp(dayEnd)}`;
  const list = (
    bucket: keyof PreviewLists,
    where: Prisma.Sql,
    limit: number,
    sort = Prisma.sql`created_at DESC`
  ) =>
    Prisma.sql`(SELECT ${bucket}::text AS bucket, _id FROM orders
      WHERE "branchId"=${branchId} AND ${where} ORDER BY ${sort}, _id DESC LIMIT ${limit})`;
  const rows = await prisma.$queryRaw<(PreviewOrder & { bucket: keyof PreviewLists })[]>(Prisma.sql`
    SELECT tabs.bucket, o._id AS id, o."customerId", o."visitId", o.status, o."deliveryDate",
      o.created_at AS "createdAt", o."frameBrand", o."frameModel", o.coating, o."lensBrand", o."lensType", o."lensIndex",
      o."rightLensStatus", o."leftLensStatus", json_build_object('name', c.name, 'mobile', c.mobile) AS customer
    FROM (
      ${list("recentOrders", Prisma.sql`created_at ${today}`, previewLimit)}
      UNION ALL
      ${list("todayDeliveries", Prisma.sql`status='Ready' AND "deliveryDate" ${today}`, previewLimit, Prisma.sql`"deliveryDate" ASC, created_at DESC`)}
      UNION ALL
      ${
        desk
          ? list(
              "pendingDeliveries",
              Prisma.sql`status='Ready'`,
              previewLimit,
              Prisma.sql`"deliveryDate" ASC NULLS LAST, created_at DESC`
            )
          : list(
              "pendingDeliveries",
              Prisma.sql`status NOT IN ('Delivered','Cancelled')`,
              OPERATIONS_PREVIEW_LIMIT
            )
      }
      UNION ALL
      ${list("todayDeliveredOrders", Prisma.sql`status='Delivered' AND "actualDeliveryDate" ${today}`, desk ? 5 : DASHBOARD_PREVIEW_LIMIT, Prisma.sql`"actualDeliveryDate" DESC`)}
      UNION ALL
      ${list("incompleteOrders", Prisma.sql`status='Draft'`, DASHBOARD_PREVIEW_LIMIT)}
    ) tabs JOIN orders o ON o._id=tabs._id
    JOIN customers c ON c._id=o."customerId" AND c."branchId"=${branchId}
    ORDER BY tabs.bucket,
      CASE WHEN tabs.bucket='todayDeliveries' OR (${desk} AND tabs.bucket='pendingDeliveries') THEN o."deliveryDate" END ASC,
      CASE WHEN tabs.bucket='todayDeliveredOrders' THEN o."actualDeliveryDate" ELSE o.created_at END DESC, o._id DESC
  `);
  const lists: PreviewLists = {
    recentOrders: [],
    todayDeliveries: [],
    pendingDeliveries: [],
    todayDeliveredOrders: [],
    incompleteOrders: [],
  };
  for (const { bucket, ...order } of rows) lists[bucket].push(order);
  return lists;
}

async function fullOrders(branchId: string, dayStart: Date, dayEnd: Date) {
  const [recentOrders, todayDeliveries, pendingDeliveries, todayDeliveredOrders, incompleteOrders] =
    await Promise.all([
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
      prisma.order.findMany({
        where: {
          branchId,
          status: "Delivered",
          actualDeliveryDate: { gte: dayStart, lte: dayEnd },
        },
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
    ]);
  return {
    recentOrders,
    todayDeliveries,
    pendingDeliveries,
    todayDeliveredOrders,
    incompleteOrders,
  };
}

export async function getStats(summary: boolean | "desk" = false) {
  const desk = summary === "desk";
  const branchId = requireBranchId();
  const { start: dayStart, end: dayEnd } = getDayRange();
  const { start: weekStart, end: weekEnd } = getWeekRange();
  const { start: monthStart, end: monthEnd } = getMonthRange();

  const thirtyDaysAgoKey = shiftDateKey(istDateKey(dayStart), -29);
  const thirtyDaysAgo = istStartOfDay(thirtyDaysAgoKey);

  const prevMonthStart = istStartOfMonth(shiftDateKey(istDateKey(monthStart), -1));
  const prevMonthEnd = new Date(monthStart.getTime() - 1);

  const [
    scalarRows,
    bills,
    balances,
    { recentOrders, todayDeliveries, pendingDeliveries, todayDeliveredOrders, incompleteOrders },
    dailySalesAgg,
    paymentsForModeSplit,
    orderStatusCounts,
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
      where: desk
        ? deliveredBalance(branchId)
        : { branchId, status: "Active", pendingAmount: { gt: 0 } },
      orderBy: desk ? [{ pendingAmount: "desc" }, { id: "desc" }] : { createdAt: "desc" },
      take: desk ? 5 : DASHBOARD_PREVIEW_LIMIT,
      select: {
        id: true,
        pendingAmount: true,
        ...(desk
          ? {
              billNumber: true,
              order: { select: { actualDeliveryDate: true } },
              visit: {
                select: {
                  orders: {
                    where: { status: "Delivered", branchId },
                    orderBy: { actualDeliveryDate: "desc" },
                    take: 1,
                    select: { actualDeliveryDate: true },
                  },
                },
              },
            }
          : {}),
        customer: { select: { name: true, mobile: true } },
      },
    }),
    desk
      ? prisma.bill.aggregate({
          where: deliveredBalance(branchId),
          _count: true,
          _sum: { pendingAmount: true },
        })
      : null,
    summary
      ? summaryOrders(branchId, dayStart, dayEnd, desk)
      : fullOrders(branchId, dayStart, dayEnd),
    desk ? [] : dailySalesRows(branchId, thirtyDaysAgo, dayEnd),
    desk ? [] : paymentModeSplitRows(branchId, monthStart, monthEnd),
    prisma.order.groupBy({ by: ["status"], where: { branchId }, _count: true }),
    desk ? [] : weeklyOrderTrendRows(branchId, thirtyDaysAgo, dayEnd),
    desk ? [] : dailyCollectionRows(branchId, thirtyDaysAgo, dayEnd),
    desk
      ? []
      : prisma.inventory.groupBy({
          by: ["category"],
          where: { branchId },
          _count: true,
        }),
    desk ? [] : paymentModeSplitRows(branchId, dayStart, dayEnd),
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
      (desk ? incompleteOrders : [...recentOrders, ...incompleteOrders])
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
    pendingAmount: scalars.pendingAmount,
    dueToday: scalars.dueToday,
    deliveredToday: scalars.deliveredToday,
    recentOrders: recentOrdersWithRx,
    todayDeliveries,
    pendingDeliveries,
    pendingBills: bills,
    ...(desk
      ? {
          deliveredDueCount: balances?._count ?? 0,
          deliveredDueAmount: balances?._sum.pendingAmount ?? 0,
          overdue: scalars.overdue,
        }
      : {}),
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
