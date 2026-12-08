# Transaction Integrity Work Log

Date: 2026-12-08  
Repo: `D:\123`  
Branch: `neon-service`  
Task: P1 transaction integrity remediation (inventory atomicity + bill numbering + idempotency review).

## Safety constraints

- No Git reset/discard/force-push; all pre-existing work preserved.
- No automatic commits.
- No production credentials, production `DATABASE_URL`, or production migrations touched.
- Migration history is append-only; existing migrations never edited.
- No new runtime dependencies unless proven necessary (none added so far).
- Concurrency safety claims require disposable PostgreSQL-backed tests.

## Phase 0 — Baseline

### Git state at start

- Branch: `neon-service`
- Working tree: dirty from prior audit and user work (pre-existing). Notable relevant files already modified before this task: `server/src/services/order.service.ts`, `bill.service.ts`, `inventory.service.ts`, `workspace.service.ts`, routes, tests, and audit docs.
- Untracked audit deliverables present: `AI_WORK_LOG.md`, `ARCHITECTURE_REVIEW.md`, `COMPLETE_CODEBASE_AUDIT.md`, `DATABASE_OPTIMIZATION_REPORT.md`, `DEPENDENCY_AUDIT.md`, `FILE_CLEANUP_REPORT.md`, `FUNCTIONAL_TEST_REPORT.md`, `PERFORMANCE_REPORT.md`, `SECURITY_AUDIT.md`.
- No files discarded.

### Documents reviewed

- `AI_WORK_LOG.md` — prior audit phases/validation.
- `COMPLETE_CODEBASE_AUDIT.md` — P1 findings for order stock and bill numbering.
- `ARCHITECTURE_REVIEW.md` — service boundaries and warehouse RBAC note.
- `DATABASE_OPTIMIZATION_REPORT.md` — bill count/retry, stock transaction gaps, sync pruning.
- `FUNCTIONAL_TEST_REPORT.md` — test coverage and gaps (no concurrency tests).
- `SECURITY_AUDIT.md` — prior P0 fixes, open risks.

### Baseline commands (before implementation)

| Command                     | Result                                                                        |
| --------------------------- | ----------------------------------------------------------------------------- |
| `git status --short`        | Dirty tree preserved (no reset).                                              |
| `git branch --show-current` | `neon-service`                                                                |
| `npm run typecheck`         | PASS                                                                          |
| `npm run test:all`          | PASS — 247 server tests / 27 files; 28 client tests / 2 files                 |
| Docker                      | Docker Desktop started; disposable PostgreSQL available for integration tests |
| Local DB                    | Disposable container only; never production                                   |

### Existing workflows identified

- Order create: `server/src/services/order.service.ts` → `assertStockAvailable()` then `Order.create()` then `decrementStockForOrder()`.
- Order status/cancel: `updateOrderStatus()` (service) and an inline duplicate handler in `server/src/routes/orders.ts`.
- Order delete: `deleteOrder()` restores stock inside `prisma.$transaction`.
- Workspace transaction: `server/src/services/workspace.service.ts` wraps check/order/stock/bill/payment.
- Bill create: `server/src/services/bill.service.ts` → `generateBillNumber()` (count+1) → create with retry.
- Bill cancel/delete: `updateBill()` / `deleteBill()` restore stock (non-atomic in update; delete is transactional).
- Inventory: `server/src/services/inventory.service.ts` → `applyStockDelta()` read-then-write; `adjustStock()` read-then-write.
- Warehouse/lens inventory: separate `server/src/services/warehouse*.ts` / lens stock modules (scoped review).
- Routes: `server/src/routes/orders.ts`, `server/src/routes/bills.ts`, `server/src/routes/inventory.ts`.

### Baseline risk confirmation

- `applyStockDelta()` performs `findFirst` then `update` (not atomic).
- `createOrder()` writes order before stock decrement, outside a transaction.
- `generateBillNumber()` uses a global daily `count + 1`; uniqueness exists (`@@unique([branchId, billNumber])`) but concurrent requests can collide/retry.
- `billNumber` format is `BILL-YYYYMMDD-NNNN` (IST date), global (not branch-specific in format).
- `workspace.service.ts` uses a separate timestamp/random bill number format; noted for consistency review.
- No DB-backed idempotency key for order/bill creation.

---

## Phase 1 — Full inventory concurrency audit

Confirmed in `server/src/services/inventory.service.ts` and callers:

- `applyStockDelta()` was `findFirst` → compute → `update` (non-atomic), and unscoped by branch.
- `adjustStock()` was read-then-write.
- `createOrder()` wrote the order before deduction, outside a transaction.
- Duplicate SKU lines were validated individually.
- `updateOrderStatus()` read → `Order.update` → restore/deduct (no atomic claim).
- `routes/orders.ts` had an inline `PATCH /:id/status` that skipped stock restore.
- `createOrder()` never persisted `OrderStockItem`; `deleteOrder()` only restores when refs exist.
- `updateOrder()` (generic PUT) wrote `status` blindly.
- `warehouseInventory.adjustStock()` had the same read-then-write race.
- `deleteCustomer()` restored stock for already-cancelled orders.

## Phase 2 — Inventory fixes implemented

- Added `resolveStockRefs()` (duplicate aggregation) and branch-scoped `findStockItem()`.
- Replaced read-then-write with conditional `updateMany` (`quantity >= n`) + `increment`
  inside transactions (`inventory.service.ts:272`, `:300`, `:348`, `:361`, `:380`).
- `createOrder` now transactional: assert → create → conditional deduct → persist
  `OrderStockItem` (`order.service.ts:141`).
- `updateOrderStatus` claims `(status, forwardedCount)` atomically; stock restore/re-deduct in
  the same transaction (`order.service.ts:461`).
- `deleteOrder` claims the delete with `deleteMany` before restoring (`order.service.ts:312`).
- Generic `updateOrder` routes `status` through an atomic claim + stock handling
  (`order.service.ts:245`).
- Removed the inline `PATCH /:id/status` route; delegates to the service.
- `workspace.service.ts` persists applied stock refs and uses shared helpers.
- Made shop and warehouse `adjustStock` conditional/atomic.

## Phase 3 — Bill numbering audit + fix

- Old `generateBillNumber()` was global daily `count + 1` (race), reliant on P2002 retries.
- Added `BillNumberCounter` model and additive migration
  `20261208120000_bill_number_counter` (table + seed from existing canonical bills).
- New `generateBillNumber(db)` uses a single atomic
  `INSERT … ON CONFLICT DO UPDATE … RETURNING` seeded from the highest existing
  `BILL-YYYYMMDD-NNNN`.
- `createBill` wraps counter + bill + customer totals in one transaction.
- `workspace.service.ts` switched from timestamp/random to the canonical generator.

## Phase 4 — Bill status/delete guards

- `updateBill` reads scoped, updates items, then claims `(id, branchId, status=oldStatus)`
  before restore/re-deduct (`bill.service.ts:283`).
- `deleteBill` claims the delete with `deleteMany` before restoring (`bill.service.ts:475`).
- Both restore exactly once for the winning request.

## Phase 5 — Idempotency / consistency review

- Cancel/delete/deliver: single-winner via atomic claims; replay-safe (no double restore).
- Order create: no idempotency key → retried POST duplicates (documented residual).
- Bill create: visit-bound dedupe retained; no-visit create not idempotent (documented).
- Delivery payment runs in a second transaction (partial-failure window, no double charge).

## Phase 6 — Automated concurrency tests

- Created `server/test/transaction-integrity.test.ts` + `server/vitest.integration.config.ts`.
- 15 tests covering oversell, duplicate lines, multi-line rollback, branch isolation,
  cancel/delete double-tap, generic edit path, warehouse adjustment, bill uniqueness, bill seed
  continuation, and bill restore/delete races.
- Guard refuses to run unless the DB name contains `kmj_tx_test`.
- Added `test:integration` script (`vitest run --config vitest.integration.config.ts`) to the
  server `package.json`.
- Disposable `postgres:16-alpine` (`kmj-tx-test`, port 55432); `prisma migrate deploy` applied
  all 8 migrations.
- Results: **15/15 pass, repeated 3× consecutively**, stable.
- Migration seed replayed via `psql` on pre-existing bills: counters seeded correctly, existing
  bills unchanged (rolled back).

## Phase 7 — Validation and reports

| Command                       | Result                        |
| ----------------------------- | ----------------------------- |
| `npx tsc --noEmit` (server)   | PASS                          |
| `npm run lint -w server`      | PASS                          |
| `npm run test:all`            | PASS — 247 server + 28 client |
| `npm run build`               | PASS                          |
| `npm run format:check`        | PASS                          |
| `npx prisma validate`         | PASS                          |
| Integration concurrency suite | PASS — 15/15 ×3               |

Reports produced:

- `INVENTORY_CONCURRENCY_REPORT.md`
- `BILL_NUMBERING_REPORT.md`
- `TRANSACTION_INTEGRITY_REPORT.md`
- `TRANSACTION_TEST_REPORT.md`
- `TRANSACTION_INTEGRITY_WORK_LOG.md` (this file)

Production status: migration **pending**; no production DB/credentials/migrations touched.
Residual risks documented in the reports (create idempotency, order-edit quantity reconciliation,
delivery-payment second transaction, warehouse vs shop stock domains).
