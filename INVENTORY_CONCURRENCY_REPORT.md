# Inventory Concurrency Report

Date: 2026-12-08
Repo: `D:\123`
Branch: `neon-service`
Scope: P1 transaction-integrity remediation — atomic inventory stock checks/deductions for the sales (order/bill) flow, plus the warehouse-app adjustment path.
Status: **Fixed and verified on a disposable PostgreSQL 16 instance.** Production was not touched.

---

## 1. Summary

The original inventory path used a classic read-then-write race:

```
findFirst(quantity)  →  compute newQty  →  update(quantity = newQty)
```

Two concurrent checkouts could both read the same quantity and both write, overselling the
last unit. Several related gaps made it worse:

- stock lookups were **not branch-scoped**;
- duplicate lines for the same SKU were validated independently;
- order rows were written **before** the stock deduction, outside a transaction;
- the order `PATCH /:id/status` route had an inline copy of the status logic that **bypassed
  stock restore entirely**;
- `createOrder` never persisted `OrderStockItem` rows, so later `deleteOrder` could not
  restore what it had deducted;
- cancel/delete restore could run twice under a double-tap;
- the generic `PUT /orders/:id` could change `status` with no stock handling at all.

All of the above are fixed with database-atomic conditional updates and transaction-scoped
claims. Behaviour that must not change (single-unit happy path, branch isolation, legacy
"model-name instead of SKU" lookup, untracked items not blocking an order) is preserved.

---

## 2. Findings and fixes

### INV-01 — Order creation oversold stock (Critical)

**Root cause** (`server/src/services/order.service.ts` original): `assertStockAvailable()` →
`Order.create()` → `decrementStockForOrder()`, each as separate statements, stock decrement
outside any transaction. The check is advisory only; the write re-used a stale value.

**Fix** (`order.service.ts:141`): order creation now runs in a single `prisma.$transaction`:

1. `assertStockAvailable(data, tx, branchId)` (fast, friendly pre-check);
2. `tx.order.create(...)`;
3. `decrementStockForOrder(data, tx, branchId)` — the **conditional** update is the real
   guard; if it matches 0 rows the whole transaction rolls back (no phantom order, no partial
   shelf drain);
4. `tx.orderStockItem.createMany(...)` persisting exactly what was deducted.

### INV-02 — Unscoped stock lookup could cross branches (High)

**Root cause** (`inventory.service.ts` original `applyStockDelta`): `db.inventory.findFirst({ where: { sku } })`
had no `branchId`, so a request in branch A could decrement branch B's row when SKUs were reused
across branches.

**Fix** (`inventory.service.ts:286` `findStockItem`): every lookup and every conditional update
carries `branchId`. `decrementStockForOrder` / `assertStockAvailable` / `restoreStockForOrder`
accept an explicit `branchId` (falling back to `requireBranchId()`).

### INV-03 — Duplicate lines for one SKU were validated separately (High)

**Root cause**: two lines of the same product were each checked against the full quantity, so a
1-unit shelf passed both lines.

**Fix** (`inventory.service.ts:272` `resolveStockRefs`): duplicate codes are merged (summed)
before validation/deduction. A two-line × qty-1 order against 1 unit is treated as demand 2 and
rejected.

### INV-04 — Status transition double-restored / double-deducted stock (High)

**Root cause** (`order.service.ts` original `updateOrderStatus`): read status, then
`Order.update`, then restore/deduct — no atomic claim. Two cancels could both restore.

**Fix** (`order.service.ts:461`): within one transaction, the transition is claimed with a
conditional update:

```ts
tx.order.updateMany({
  where: {
    id,
    branchId,
    status: oldStatus,
    forwardedCount: order.forwardedCount,
  },
  data: updateData,
});
```

Only the request whose `updateMany` matches a row touches stock. The loser gets `409`. Stock
restore (cancel) and re-deduct (un-cancel) execute in the same transaction as the claim.

### INV-05 — Inline `PATCH /orders/:id/status` bypassed stock restore (High)

**Root cause** (`server/src/routes/orders.ts`): a duplicate handler re-implemented status
changes and never called `restoreStockForOrder` on cancel.

**Fix**: the inline handler was removed; the route now delegates to
`orderController.updateStatus` → `orderService.updateOrderStatus` (same atomic path). Split
payment handling was preserved (the controller passes `splits` into the service, which uses the
shared `paymentSplits` helpers). See `server/src/routes/orders.ts:97`.

### INV-06 — Created orders did not persist `OrderStockItem` (Medium)

**Root cause**: `createOrder` deducted stock but wrote no `order_stock_items`, so
`deleteOrder` (which only restores when `stockItems.length > 0`) silently restored nothing.

**Fix**: `createOrder` persists the applied refs returned by
`decrementStockForOrder` (`order.service.ts:184`). `workspace.service.ts` does the same when the
caller did not send explicit stock lines.

### INV-07 — Concurrent double delete restored stock twice (High)

**Root cause**: `deleteOrder` restored stock then deleted; two deletes could both restore.

**Fix** (`order.service.ts:312`): children are removed, then the delete is claimed with
`deleteMany({ id, branchId })`; only the transaction that actually removes the row restores
stock. A losing request gets `404`. `Bill` delete uses the same claim pattern
(`bill.service.ts:475`).

### INV-08 — Generic `PUT /orders/:id` could change status with no stock handling (High)

**Root cause**: `updateOrder` wrote `status` straight through (the customer edit form sends
`status`), bypassing all guards.

**Fix** (`order.service.ts:245`): non-status fields write unconditionally; a status change is a
separate atomic claim (`where status = oldStatus`) that restores on `→ Cancelled` and re-deducts
on `Cancelled →`. Repeated same-status edits are stock no-ops. Concurrent double cancels restore
once.

### INV-09 — Shop `adjustStock` could go negative under race (Medium)

**Fix** (`inventory.service.ts:202`): negative deltas use
`updateMany({ where: { id, quantity: { gte: -amount } }, data: { increment: amount } })`; positive
deltas use `increment`. Throws `400` when the predicate matches nothing.

### INV-10 — Warehouse-app `adjustStock` had the same read-then-write race (Medium)

**Fix** (`warehouseInventory.service.ts:118`): same conditional-update pattern on
`warehouse_inventory`. Covered by a concurrency test.

### INV-11 — Customer delete double-restored cancelled orders (Medium)

**Root cause** (`customer.service.ts` `deleteCustomer`): restored stock for every order including
already-`Cancelled` ones, double-counting a cancel's prior restore.

**Fix**: cancelled orders are skipped during customer deletion.

---

## 3. Required scenario coverage

| Required scenario               | Coverage                                                                         | Evidence                                                                       |
| ------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Concurrent last-unit orders     | 8 parallel `createOrder` on qty 1 → exactly 1 order, qty 0                       | `transaction-integrity.test.ts` "never oversells the last unit…"               |
| Multi-product / duplicate lines | duplicate SKU lines aggregated; multi-line rollback when one line short          | "treats duplicate lines…", "rolls back every line…"                            |
| Branch / warehouse isolation    | branch A qty untouched by branch B order; warehouse decrement cannot go negative | "keeps branch inventory isolated", "never drives warehouse quantity negative…" |
| Cancel/billing races            | concurrent double cancel restores once; concurrent bill cancel restores once     | "restores stock exactly once under a concurrent cancel…", bill cancel test     |
| Repeated requests               | repeated cancel/delete are no-ops/`404`/`409`, never double restore              | cancel/delete/updateOrder repeated tests                                       |
| Partial failure / rollback      | a failing line rolls back already-applied lines                                  | "rolls back every line when one line… is short"                                |
| No double stock restore         | delete claim + status claim + cancelled-skip                                     | all restore tests assert exact final quantity                                  |

---

## 4. Verification (disposable PostgreSQL only)

- Container: `postgres:16-alpine`, database `kmj_tx_test`, port `55432` (separate from the dev
  DB on `5432`).
- `prisma migrate deploy` applied all 8 migrations on the disposable DB successfully.
- Concurrency suite: **15/15 tests pass**, repeated **3× consecutively** with identical results
  (`server/test/transaction-integrity.test.ts`). Integration config refuses to run unless the
  database name contains `kmj_tx_test`.
- Default `npm test`: 247/247 server unit tests still pass (no regression).
- `npm run typecheck`, `npm run lint`, `npm run build`, `npm run format:check` all pass.

---

## 5. Residual risks (not fixed in P1, documented)

1. **Create idempotency**: `POST /orders` has no `Idempotency-Key`. An automatic network retry
   creates a second order and deducts again. Cancel/delete are idempotent, but create is not.
   Recommended: accept and persist an idempotency key, return the prior result on replay.
2. **Order edit quantity/items** (`PUT /orders/:id`) does not adjust stock when `quantity` or
   product fields change. The status/cancel path is now safe, but inventory-affecting edits are
   not reconciled. Recommended: either block quantity edits after deduction or apply an
   atomic delta on edit.
3. **Bill item edits** do not re-derive `BillStockItem` (pre-existing; bill creation carries
   stock lines from the client, not a server-side deduction).
4. **Warehouse vs shop inventory** are separate tables (`warehouse_inventory` vs
   `inventory`). Orders only deduct branch-scoped `inventory`. Warehouse app adjustments are
   now atomic but are a different stock domain.
5. **Isolation level**: the guarantees rely on conditional `UPDATE ... WHERE` semantics under
   PostgreSQL Read Committed, which is sufficient for these predicates. No `SERIALIZABLE`
   dependency is introduced.
