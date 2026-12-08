# Transaction Test Report

Date: 2026-12-08
Repo: `D:\123`
Branch: `neon-service`
Scope: Evidence for the P1 transaction-integrity changes (inventory atomicity + bill numbering).
Environment: **disposable PostgreSQL 16 in Docker** — production was never contacted.

---

## 1. Test environment

| Item                    | Value                                   |
| ----------------------- | --------------------------------------- |
| Docker                  | 29.7.2                                  |
| Image                   | `postgres:16-alpine`                    |
| Container               | `kmj-tx-test`                           |
| Host port               | `55432` (dev DB on `5432` was not used) |
| Database                | `kmj_tx_test`                           |
| User / password         | `test` / `test`                         |
| Prisma connection limit | `PRISMA_CONNECTION_LIMIT=20`            |

The suite (`server/test/transaction-integrity.test.ts`) hard-refuses to run unless
`DATABASE_URL` contains `kmj_tx_test`:

```ts
if (!/kmj_tx_test/.test(DB_URL)) throw new Error("Refusing to run …");
```

It is **not** part of `npm test` (the default `vitest.config.ts` only includes
`src/**/*.test.ts`). It runs only via the dedicated `vitest.integration.config.ts`, exposed as
`npm run test:integration` in the server workspace.

---

## 2. Migration application (disposable DB)

```text
Applying migration `20260816000000_init`
Applying migration `20260913160429_warehouse_demand`
Applying migration `20261005000000_add_user_primary_branch`
Applying migration `20261011120000_add_ayushman_fields`
Applying migration `20261108000000_whatsapp_cloud`
Applying migration `20261114120000_whatsapp_worker_indexes`
Applying migration `20261205000000_incremental_sync`
Applying migration `20261208120000_bill_number_counter`
All migrations have been successfully applied.
```

The new counter migration applied cleanly, including its seed statement, on a schema-fresh
database.

---

## 3. Concurrency suite — 15 tests

`npx vitest run --config vitest.integration.config.ts`

**Inventory atomicity**

1. never oversells the last unit under concurrent orders (8 parallel, qty 1)
2. treats duplicate lines for the same SKU as one aggregated demand
3. rolls back every line when one line in a multi-product order is short
4. keeps branch inventory isolated (branch A vs branch B)
5. restores stock exactly once under a concurrent cancel (double-tap)
6. restores stock exactly once under a concurrent double-delete
7. restores exactly once across sequential restore calls only when invoked

**Warehouse stock adjustment**

8. never drives warehouse quantity negative under concurrent decrements

**Generic order edit (PUT /orders/:id)**

9. restores stock when status is cancelled through the edit path, exactly once
10. restores exactly once under a concurrent double cancel through the edit path
11. does not touch stock when editing non-status fields

**Bill numbering**

12. issues unique, gap-free numbers under concurrent checkouts (12 parallel → `0001..0012`)
13. continues from the highest pre-existing canonical bill instead of colliding (`0007 → 0008 → 0009`)
14. restores bill stock exactly once under concurrent cancels
15. restores bill stock exactly once under concurrent double-delete

### Results (three consecutive runs)

```text
=== RUN 1 ===  Test Files 1 passed (1)   Tests 15 passed (15)   Duration 3.07s
=== RUN 2 ===  Test Files 1 passed (1)   Tests 15 passed (15)   Duration 3.09s
=== RUN 3 ===  Test Files 1 passed (1)   Tests 15 passed (15)   Duration 3.13s
```

(Earlier the same suite ran 11/11 and 14/14 before the warehouse and edit-path cases were added;
all runs green.)

---

## 4. Migration seed verification (SQL replay on disposable DB)

The exact seed statement from the migration was replayed against pre-existing bills, inside a
transaction that was rolled back, to prove old data is never renumbered:

Pre-existing bills: `BILL-20261208-0003`, `BILL-20261208-0011`, `BILL-20261207-0005`,
`BILL-1700000000-legacy`.

```text
--- counters (expect 20261207=5, 20261208=11) ---
 dateKey  | lastNumber
----------+------------
 20261207 |          5
 20261208 |         11

--- bills untouched (expect all 4 numbers, unchanged) ---
       billNumber
------------------------
 BILL-1700000000-legacy
 BILL-20261207-0005
 BILL-20261208-0003
 BILL-20261208-0011
```

Legacy (non-canonical) numbers are ignored; canonical per-day maxima are seeded; existing bill
rows are unchanged. Transaction rolled back, so no residue.

---

## 5. Standard validation matrix

| Command                                        | Result                                                   |
| ---------------------------------------------- | -------------------------------------------------------- |
| `cd server; npx tsc --noEmit -p tsconfig.json` | PASS                                                     |
| `cd server; npm run lint`                      | PASS                                                     |
| `npm run test:all`                             | PASS — server 247/247 (27 files), client 28/28 (2 files) |
| `npm run build`                                | PASS                                                     |
| `npm run format:check`                         | PASS (client, server, warehouse)                         |
| `cd server; npx prisma validate`               | PASS                                                     |

---

## 6. Reproduce

```powershell
# 1) disposable database
docker rm -f kmj-tx-test 2>$null
docker run -d --name kmj-tx-test `
  -e POSTGRES_USER=test -e POSTGRES_PASSWORD=test -e POSTGRES_DB=kmj_tx_test `
  -p 55432:5432 postgres:16-alpine

# wait until ready
docker exec kmj-tx-test pg_isready -U test -d kmj_tx_test

# 2) apply migrations
cd D:\123\server
$env:DATABASE_URL="postgresql://test:test@localhost:55432/kmj_tx_test?schema=public"
npx prisma migrate deploy

# 3) run concurrency suite
$env:PRISMA_CONNECTION_LIMIT="20"
npm run test:integration

# 4) teardown
docker rm -f kmj-tx-test
```

---

## 7. Limitations of this evidence

- It proves the code paths are concurrency-safe **against PostgreSQL 16 with the default
  Read Committed isolation**, which is the production engine family.
- It does **not** prove production readiness: the new migration has not been applied to
  production, and no production smoke test was performed (forbidden by the task constraints).
- The suite is intentionally excluded from `npm test`, so CI must add an explicit job (with a
  disposable Postgres service) if it is to run automatically.
