import { prisma } from "../db/prisma";
import { requireBranchId } from "../utils/scope";

// The remaining amount on an active bill already includes all payments against it.
// Apply only unallocated customer payments separately. Never rewrite unchanged rows.
export async function recalculateCustomerTotals() {
  const branchId = requireBranchId();
  const [counts] = await prisma.$queryRaw<{ total: number; updated: number }[]>`
 WITH visits_by_customer AS (
   SELECT "customerId", COUNT(*)::int AS visits FROM visits
   WHERE "branchId"=${branchId} GROUP BY "customerId"
 ), billed AS (
   SELECT "customerId", SUM("totalAmount") AS spent,SUM("pendingAmount") AS due FROM bills
   WHERE "branchId"=${branchId} AND status='Active' GROUP BY "customerId"
 ), unallocated AS (
   SELECT "customerId", SUM(amount) AS paid FROM payments
   WHERE "branchId"=${branchId} AND "billId" IS NULL GROUP BY "customerId"
 ), totals AS (
   SELECT c._id,c.updated_at,COALESCE(v.visits,0) AS visits,COALESCE(b.spent,0) AS spent,
     GREATEST(0,COALESCE(b.due,0)-COALESCE(p.paid,0)) AS due
   FROM customers c
   LEFT JOIN visits_by_customer v ON v."customerId"=c._id
   LEFT JOIN billed b ON b."customerId"=c._id
   LEFT JOIN unallocated p ON p."customerId"=c._id
   WHERE c."branchId"=${branchId}
 ), changed AS (
   UPDATE customers c SET "totalVisits"=t.visits,"totalSpent"=t.spent,"pendingAmount"=t.due,
     updated_at=timezone('UTC',statement_timestamp())
   FROM totals t WHERE c._id=t._id AND c."branchId"=${branchId}
     AND c.updated_at=t.updated_at
     AND (c."totalVisits",c."totalSpent",c."pendingAmount") IS DISTINCT FROM (t.visits,t.spent,t.due)
   RETURNING c._id
 )
 SELECT (SELECT COUNT(*)::int FROM totals) AS total, COUNT(*)::int AS updated FROM changed`;
  return counts;
}
