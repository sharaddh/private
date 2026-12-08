# Bill Numbering Report

Date: 2026-12-08
Repo: `D:\123`
Branch: `neon-service`
Scope: P1 — replace race-prone bill-number generation with a DB-atomic, uniqueness-enforced sequence, without renumbering existing bills.
Status: **Fixed and verified on a disposable PostgreSQL 16 instance.** Production migration **not** applied.

---

## 1. Existing numbering scheme (preserved)

- Format: `BILL-YYYYMMDD-NNNN`
  - `YYYYMMDD` = business date in **IST** (`istDateKey(new Date())`), not host-local time.
  - `NNNN` = zero-padded 4-digit sequence (`padStart(4, "0")`; values above 9999 grow naturally).
- Scope: **global per IST business day**, shared across branches. This was the observable
  behaviour of the old `count + 1` implementation and is preserved exactly.
- Database uniqueness already existed: `Bill @@unique([branchId, billNumber])`.

## 2. Root cause of the race

`server/src/services/bill.service.ts` (original `generateBillNumber`):

```ts
const count = await prisma.bill.count({
  where: { billNumber: { startsWith: prefix } },
});
return `${prefix}${String(count + 1).padStart(4, "0")}`;
```

Two concurrent checkouts both read the same `count` and both generate the same number. The
unique constraint then rejects one write and the create loop retried — i.e. **the collision was
expected and papered over with retries**, and each retry re-ran the same read. This is a
classic `count + 1` race, not a concurrency-safe generator.

`workspace.service.ts` used a _different_ format, `BILL-${Date.now()}-${random}`, so the
one-screen checkout produced inconsistent bill numbers.

## 3. New implementation

### 3.1 Counter model / table

`server/prisma/schema.prisma`:

```prisma
model BillNumberCounter {
  dateKey    String   @id
  lastNumber Int      @default(0)
  updatedAt  DateTime @updatedAt @map("updated_at")
  @@map("bill_number_counters")
}
```

The counter lives in its own table so it survives bill edits/deletes (a count-based generator
would reuse numbers after a deletion).

### 3.2 Atomic acquisition

`server/src/services/bill.service.ts:116` `generateBillNumber(db)`:

```sql
INSERT INTO "bill_number_counters" ("dateKey", "lastNumber", "updated_at")
VALUES (
  $dateKey,
  COALESCE((
    SELECT MAX(SUBSTRING("billNumber" FROM 15)::int)
    FROM "bills"
    WHERE "billNumber" LIKE $prefix AND "billNumber" ~ '^BILL-[0-9]{8}-[0-9]+$'
  ), 0) + 1,
  CURRENT_TIMESTAMP
)
ON CONFLICT ("dateKey") DO UPDATE
SET "lastNumber" = GREATEST("bill_number_counters"."lastNumber", EXCLUDED."lastNumber" - 1) + 1,
    "updated_at" = CURRENT_TIMESTAMP
RETURNING "lastNumber";
```

Why this is safe:

- PostgreSQL serialises `INSERT ... ON CONFLICT DO UPDATE` per conflicting key, so concurrent
  requests queue on the same `dateKey` row and each receive a distinct `lastNumber`.
- The **insert** branch seeds from the highest existing canonical bill for that day (legacy data
  written before the counter existed).
- The **conflict** branch takes `GREATEST(counter, seededMax) + 1`, so a database that already
  has bills — but no counter row, or a stale counter — continues after the highest number and
  never collides.
- Existing bills are only **read** for the seed; they are never updated or renumbered.
- Non-canonical legacy numbers (e.g. old `BILL-<epoch>-<rand>` workspace bills) are excluded by
  the regex, so they do not distort the sequence.

### 3.3 Callers

- `createBill` (`bill.service.ts:150`) now runs counter acquisition + `bill.create` +
  `customer` totals update in a single `prisma.$transaction` (`bill.service.ts:210`).
- `workspace.service.ts` now calls the same `generateBillNumber(tx)` instead of the ad-hoc
  timestamp number, so one-screen checkouts use the canonical format and share the same
  race-free sequence.
- The previous defensive P2002 retry loop is retained as a last-resort safety net (collar), not
  as the primary mechanism.

### 3.4 Migration

`server/prisma/migrations/20261208120000_bill_number_counter/migration.sql` (append-only,
new migration — no existing migration edited):

1. `CREATE TABLE "bill_number_counters" (...)`.
2. Seed from existing bills:
   ```sql
   INSERT INTO "bill_number_counters" ("dateKey","lastNumber","updated_at")
   SELECT SUBSTRING("billNumber" FROM 6 FOR 8),
          MAX(SUBSTRING("billNumber" FROM 15)::int),
          CURRENT_TIMESTAMP
   FROM "bills"
   WHERE "billNumber" ~ '^BILL-[0-9]{8}-[0-9]+$'
   GROUP BY SUBSTRING("billNumber" FROM 6 FOR 8)
   ON CONFLICT ("dateKey") DO NOTHING;
   ```

The migration is additive: it creates one table and inserts counter rows. It does not alter or
delete any `bills` row.

## 4. Verification (disposable PostgreSQL only)

Environment: `postgres:16-alpine`, database `kmj_tx_test`, port `55432`.

| Check                                                                                                                  | Result                                                                      |
| ---------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `prisma migrate deploy` (all 8 migrations incl. `20261208120000_bill_number_counter`)                                  | PASS                                                                        |
| 12 concurrent `createBill` in one branch                                                                               | 12 unique numbers, exactly `0001..0012`, 12 bill rows                       |
| Runtime seed: pre-existing `BILL-<today>-0007` + a legacy non-canonical number                                         | next = `0008`, then `0009`; legacy ignored                                  |
| Migration seed SQL replayed on disposable DB with canonical bills `20261208-0011`, `20261207-0005` and one legacy bill | counters `20261208=11`, `20261207=5`; all 4 existing bill numbers unchanged |
| Concurrent bill cancel double-restore                                                                                  | stock restored exactly once                                                 |
| Concurrent bill delete double-restore                                                                                  | stock restored exactly once                                                 |
| Default unit tests / typecheck / lint / build                                                                          | PASS                                                                        |

Test file: `server/test/transaction-integrity.test.ts` (describe `bill numbering`). Repeated 3×;
stable.

## 5. Rollback plan

The counter is a **generator only**; bills are independent rows. To roll back:

```sql
DROP TABLE "bill_number_counters";
```

and revert the code changes. This is safe because:

- no `bills` row is modified by the feature;
- on next generation after rollback/redeploy, the counter is recreated and reseeded from the
  highest existing bill for the day;
- worst case is a skipped number (a gap), never a duplicate or a renumber.

Do **not** run this on production without the standard migration rollback procedure. The
migration is currently **pending** in production (it was only applied to the disposable
database).

## 6. Residual risks

1. **Cross-branch numbering remains global.** This deliberately preserves the previous
   observable behaviour. If per-branch daily sequences are desired later, the counter key must
   become `(branchId, dateKey)`, which would change the numbering contract — treat as a
   product decision, not a bug fix.
2. **Gap on failed create.** If a transaction reserves a number and then fails (e.g. customer
   update error), that number is skipped. Gaps are acceptable for invoice numbering; duplicates
   are not, and duplicates are now impossible.
3. **Clock/date boundary.** Numbers are keyed by IST business date. Two requests around IST
   midnight can legitimately land in different daily sequences; this matches the previous
   behaviour.
