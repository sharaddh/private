# Transaction Integrity Report

Date: 2026-12-08
Repo: `D:\123`
Branch: `neon-service`
Scope: P1 transaction-integrity remediation — atomic inventory, race-free bill numbering, and an idempotency/consistency review.
Verdict: **Code-level integrity fixes implemented and verified against a disposable PostgreSQL 16 instance.** Production is **not** migrated or smoke-tested; do not treat this as production sign-off.

---

## 1. What changed

| File                                                                        | Change                                                                                                                                                                                                                                                                                  |
| --------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/services/inventory.service.ts`                                  | Branch-scoped atomic stock lookup; conditional (predicate) decrement/increment; duplicate-line aggregation; atomic shop `adjustStock`.                                                                                                                                                  |
| `server/src/services/order.service.ts`                                      | `createOrder` is transactional (order + conditional deduction + persisted `OrderStockItem`); `updateOrderStatus` claims the transition atomically; `deleteOrder` claims the delete; generic `updateOrder` routes `status` through the same guards; split payment on delivery preserved. |
| `server/src/routes/orders.ts`                                               | Removed the inline `PATCH /:id/status` copy that bypassed stock restore; route delegates to the service.                                                                                                                                                                                |
| `server/src/services/bill.service.ts`                                       | Atomic daily counter (`INSERT … ON CONFLICT … RETURNING`); `createBill` counter+bill+customer in one transaction; `updateBill`/`deleteBill` claim status/row atomically before restoring stock.                                                                                         |
| `server/src/services/workspace.service.ts`                                  | One-screen checkout now uses the canonical race-free bill number and persists applied `OrderStockItem`s.                                                                                                                                                                                |
| `server/src/services/customer.service.ts`                                   | Customer deletion skips already-`Cancelled` orders (no double restore).                                                                                                                                                                                                                 |
| `server/src/services/warehouseInventory.service.ts`                         | Warehouse `adjustStock` made conditional/atomic.                                                                                                                                                                                                                                        |
| `server/prisma/schema.prisma`                                               | Added `BillNumberCounter` model (`bill_number_counters`).                                                                                                                                                                                                                               |
| `server/prisma/migrations/20261208120000_bill_number_counter/migration.sql` | New additive migration: counter table + seed from existing bills.                                                                                                                                                                                                                       |
| `server/test/transaction-integrity.test.ts`                                 | New real-DB concurrency suite (15 tests).                                                                                                                                                                                                                                               |
| `server/vitest.integration.config.ts`                                       | Separate integration config (not part of `npm test`).                                                                                                                                                                                                                                   |

No existing migration was edited. No dependency was added. No production credential or URL was
used.

---

## 2. Guarantees now provided

1. **No oversell on the last unit.** The deduction is
   `UPDATE inventory SET quantity = quantity - n WHERE id = ? AND quantity >= n`.
   PostgreSQL re-evaluates the predicate after any competing writer commits, so a stale read
   cannot reduce below zero. A zero-row match throws `400` and rolls back the whole transaction.
2. **Order and stock are atomic.** Either the order exists with the exact stock it reserved
   (persisted as `OrderStockItem`), or nothing is written.
3. **Status changes are single-winner.** Cancel/delete/deliver transitions are claimed with
   `UPDATE ... WHERE status = oldStatus` (plus `forwardedCount` for partial forwarding). Only the
   winner mutates stock; the loser receives `409`/`404` and never double-restores.
4. **Branch isolation.** Every stock read/write is filtered by `branchId`.
5. **Bill numbers are unique under concurrency**, format and global-daily scope unchanged, and
   existing bills are never renumbered.
6. **Workspace checkout** participates in the same safety properties (single transaction,
   shared counter, shared stock helpers).

---

## 3. Behaviour preserved (no silent regressions)

- Bill number format `BILL-YYYYMMDD-NNNN` and global per-IST-day scope unchanged.
- Legacy lookup fallback (order line may carry a model name instead of a SKU) preserved.
- Items with **no inventory row** are still "untracked" and do not block an order (they simply
  produce no deduction/restore), matching prior behaviour.
- Split-payment collection on `Delivered` still writes one payment row per tender and updates
  bill/customer in a transaction.
- Bill creation for a visit that already has a non-cancelled bill still returns the existing bill
  (existing dedupe behaviour).
- Intentional change: one-screen `workspace` checkouts now emit canonical `BILL-YYYYMMDD-NNNN`
  numbers instead of the old `BILL-<epoch>-<rand>` format. Existing bills are untouched.

---

## 4. Idempotency / consistency review

| Operation                                | Replay behaviour                                                                      | Safe?                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------- | ------------------------------- |
| Cancel order (service or edit path)      | Second request fails `400`/`409`; stock restored once                                 | Yes (tested)                    |
| Delete order                             | Second request `404`; stock restored once                                             | Yes (tested)                    |
| Cancel bill                              | Second request no-op/`409`; stock restored once                                       | Yes (tested)                    |
| Delete bill                              | Second request `404`; stock restored once                                             | Yes (tested)                    |
| Deliver + collect payment                | Status claim allows one delivery; second attempt rejected before payment              | Yes                             |
| Create order (`POST /orders`)            | No idempotency key → a retried POST creates a second order and deducts again          | **No — residual**               |
| Create bill (`POST /bills`, visit-bound) | Returns existing non-cancelled bill for the same visit                                | Partial                         |
| Create bill (no visit)                   | No idempotency key → retried POST creates a second bill (new number, no stock effect) | **No — residual**               |
| Bill/order numbers                       | Counter guarantees uniqueness; failed transaction can leave a gap                     | Acceptable (gaps OK, dupes not) |

**Recommendation for the residual create-idempotency gap:** honour an `Idempotency-Key` header,
persist `(branchId, key, operation)` with the resulting entity id, and return the stored result
on replay. This is an additive feature and was out of P1 scope.

---

## 5. Partial-failure analysis

- **Order create**: all writes are in one transaction; a failed deduction rolls back the order
  and every other line (tested).
- **Status change + stock**: stock restore/re-deduct is inside the claim transaction; a failure
  rolls back the status change too.
- **Payment on delivery**: recorded in a second transaction after the status claim. A failure
  there leaves the order `Delivered` without the payment — same exposure as before this task,
  and it is **not** a double-charge. Documented as residual (non-stock) risk.
- **Bill create**: counter, bill, customer totals commit together; a failure skips a number but
  leaves no orphan bill.

---

## 6. Verification matrix

| Check                          | Command                                            | Result                                   |
| ------------------------------ | -------------------------------------------------- | ---------------------------------------- |
| Typecheck                      | `npm run typecheck` / `tsc --noEmit`               | PASS                                     |
| Lint                           | `npm run lint -w server`                           | PASS                                     |
| Unit/integration default suite | `npm run test:all`                                 | PASS — 247 server (27 files) + 28 client |
| Real-DB concurrency suite      | `vitest run --config vitest.integration.config.ts` | PASS — **15/15**, repeated 3×            |
| Build                          | `npm run build`                                    | PASS                                     |
| Formatting                     | `npm run format:check`                             | PASS                                     |
| Prisma schema                  | `npx prisma validate`                              | PASS                                     |
| Migrations on disposable DB    | `prisma migrate deploy`                            | PASS — 8 migrations incl. new counter    |

Full test evidence and reproduction commands: `TRANSACTION_TEST_REPORT.md`.

---

## 7. Residual risks / out of scope

1. Create-idempotency for orders/bills without a visit (see §4).
2. Order edit changing `quantity`/products does not reconcile stock (status path is safe).
3. Bill item edits do not re-derive stock lines (pre-existing design).
4. Delivery payment is a second transaction (partial-failure window, no double charge).
5. Warehouse and shop inventory are separate tables (separate stock domains).
6. Unrelated production-readiness items remain open from prior audits (warehouse RBAC policy,
   camera credentials, dependency advisories, CSP, etc.) and are not addressed here.

## 8. Production status

- New migration is **pending** in production; it was only applied to the disposable DB.
- No production database, credential, or migration was touched.
- Applying to production requires the normal `prisma migrate deploy` procedure plus a smoke test
  (create/cancel an order and a bill) and the documented rollback (`DROP TABLE
"bill_number_counters"`) if needed.
