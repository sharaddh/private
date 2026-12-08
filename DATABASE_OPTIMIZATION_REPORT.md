# Database Optimization Report

Date: 2026-12-08  
Scope: Prisma schema/indexes, query patterns, transactions, sync change log, connection config. No production DB changes/migrations were run.

## Evidence classes
- **Local-tested**: code inspection + unit tests + typecheck/build pass.
- **Production-config pending**: Neon PG 18.7 read-only version/branch check only; migration status observed read-only in prior session.
- **Not production-verified**: no EXPLAIN ANALYZE / query plans against production data.

## Schema/index overview
- Migrations present: `20260816000000_init`, `20260913160429_warehouse_demand`, `20261005000000_add_user_primary_branch`, `20261011120000_add_ayushman_fields`, `20261108000000_whatsapp_cloud`, `20261114120000_whatsapp_worker_indexes`, `20261205000000_incremental_sync` (7 dirs).
- Production Neon read-only check (prior session): PG **18.7**, 6 migrations applied; `20261205000000_incremental_sync` pending; `sync_changes` table absent. **Do not run in prod here.**
- Prisma schema has tenant `branchId` fields and many `@@index([branchId, ...])` definitions; also unique constraints on natural keys (e.g., `users.email`, `branches.code`, `Camera.serialNumber`).
- Prisma client generated locally v6.19.3 during build.

## Findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P1 | `server/src/services/bill.service.ts` | Bill number generation uses `count({ where: { billNumber startsWith prefix } }) + 1`, then unique-create retry loop (`MAX_BILL_NUMBER_ATTEMPTS`). Under concurrency, count may be stale; duplicates/retries possible. | `generateBillNumber()`: `const count = await prisma.bill.count(...)`; `String(count + 1).padStart(4, '0')`; create wrapped in retry loop on unique conflict. Unique constraint exists in schema/model. | Use DB sequence/counter row with `SELECT ... FOR UPDATE` or atomic `increment` under transaction; keep unique constraint as backstop. | No. | Server tests pass, but do not simulate concurrent bill creation. |
| P1 | `server/src/services/order.service.ts`, `server/src/services/inventory.service.ts` | Stock availability check and stock decrement are not in one transaction with order creation; concurrent orders can oversell. | `createOrder()` calls `assertStockAvailable(data)` then `Order.create(...)`; inventory decrement via `decrementStockForOrder` after create; `applyStockDelta` uses updateMany/update. | Wrap availability check + atomic conditional decrement (`quantity: { gte: needed }`, `decrement`) in `prisma.$transaction` and fail fast if update count < expected. | No. | Unit tests pass; no concurrent oversell test. |
| P1 | `server/src/services/sync.service.ts` | `sync_changes` rows are written on every mutation but pruning function is not scheduled from runtime/worker. | `pruneSyncChanges()` defined; `git grep -n "pruneSyncChanges"` shows only definition + test; no runtime caller in `worker.ts`/`index.ts`. Pending prod migration not applied. | Schedule pruning (daily) through existing WhatsApp worker retention sweep or a dedicated cron; ensure migration is reviewed/applied by owner in prod. | No. | `sync.service.test.ts` passes. |
| P2 | `server/src/services/dashboard.service.ts` | Dashboard historically fans out multiple queries; prior report recommends aggregation. | `KMJ_ERP_Database_Optimization_Architecture_Report.md` §3.2. Code has dashboard service tests. | Add DB-level aggregates/materialized view only after measuring with EXPLAIN on prod-sized data. | No. | Local tests pass. |
| P2 | `server/src/middleware/cache.ts`, `server/src/middleware/branch.ts` | Cache key includes user/role/branch/path; branch middleware + caching ordering was previously identified as needing review. | `cacheKey()` includes `branchId || header || query`; canonicalizes volatile params. | Add integration tests proving cross-branch cache isolation and that invalidation respects branch scope. | No. | `cache.test.ts` passes locally. |
| P2 | `server/src/db/prisma.ts` | Connection pool settings are implicit/default; no explicit `connection_limit` guidance for pooled Neon + multiple Render instances. | `prisma.ts` constructs client; env supports `DATABASE_URL_UNPOOLED` for migrations. | Document/tune `connection_limit` per instance; prefer pooled `DATABASE_URL` at runtime. | No. | N/A. |
| P2 | `server/src/routes/report` / `services` | Report queries may fetch raw rows then aggregate in JS (potential memory/egress overhead). | Prior DB report §3.3. | Move aggregations into SQL with `groupBy`/`$queryRaw` after measurement. | No. | N/A. |
| P3 | `server/src/services/auth.service.ts` | `ownerCount = await User.count({ where: { role: 'owner' } })` used during registration/owner checks; race at most one owner can still occur without unique index. | `auth.service.ts:324`. | Enforce via schema/constraint if business rule is strict; otherwise acceptable. | No. | Auth tests pass. |

## Recommended next steps (not applied)
1. Review `20261205000000_incremental_sync` migration SQL with owner; apply only through approved deployment process.
2. Add concurrency tests for bill number + stock decrement.
3. Add scheduled `pruneSyncChanges()` call with retention aligned to `sync_changes` TTL.
4. Instrument slow queries (Prisma query events / DB logs) before changing dashboard/report query shapes.
