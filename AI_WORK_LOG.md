# AI Work Log — KMJ Optical ERP Engineering Audit

> Living document. Records every phase of the audit: what was inspected, found,
> changed, and verified. Updated continuously as the audit progresses.

## Audit Constraints (non-negotiable)

- Preserve all existing uncommitted/staged work. No `git reset`, `--force`, or automatic commits.
- Never expose secrets, modify production credentials/`DATABASE_URL`, run production migrations,
  delete backups/migrations/history, or delete production resources.
- No file/code deletion without evidence (dynamic imports, scripts, Docker COPY, CI/deploy refs, runtime access).
- Preserve UI/business functionality. No unnecessary libraries or refactors.
- Distinguish evidence classes: **local-tested** vs **production-config pending** vs **production-verified**.

## Phase 0 — Baseline (captured at audit start)

| Item                         | Value                                                        |
| ---------------------------- | ------------------------------------------------------------ |
| Working dir                  | `D:\123`                                                     |
| Branch                       | `neon-service`                                               |
| Latest commit                | `09c28d7a neon configurations`                               |
| Tracked files                | 883                                                          |
| Staged changes               | 14 `server/dist/**` deletions (`git rm --cached`)            |
| Unstaged changes             | 99 files (Prettier reformat + prior backup/docs/CI edits)    |
| Node                         | v24.14.0                                                     |
| npm                          | 11.9.0                                                       |
| Local DB image (dev compose) | `postgres:16-alpine`                                         |
| Production DB                | Neon PG 18.7 (`fragrant-sky-09198255`, branch `production`)  |
| Migrations                   | 7 dirs, 6 applied; `20261205000000_incremental_sync` pending |

### Repo stack

- **server/** — Express + TypeScript + Prisma (PostgreSQL) + Redis + Socket/relay. Runtime entry `server/src/index.ts` connects **Prisma only**.
- **client/** — React + Vite + TypeScript (frontend).
- **warehouse/** — React + Vite + TypeScript (warehouse app).
- **relay-server/** — camera relay assets (`mediamtx.exe`, `dh-p2p`), referenced by `server/src/services/camera.service.ts` and `client/src/pages/Cameras.tsx`.
- **backup/** — backup/restore tooling (shell + docker compose).

### Pre-existing work preserved

- Prettier reformat of 92 client/warehouse/server files (2431 ins / 2281 del).
- Staged removal of 14 generated `server/dist` files from Git index (local build output intact).
- Prior backup toolchain fixes (`backup/backup.sh` UTC date logic, `backup/docker-compose.test.yml` `TZ=UTC`, docs corrections).
- Security/CI cleanup: `.gitignore` production-env patterns, CI runs `npm run test:all`, root `test:all` script.

### Validation baseline (all pass at audit start)

| Check                   | Result                                       |
| ----------------------- | -------------------------------------------- |
| `npm run typecheck`     | rc0                                          |
| `npm run lint`          | rc0 (138 warnings: client 108, warehouse 30) |
| `npm run test` (server) | 247 pass / 27 files                          |
| `npm run test:all`      | 247 (server) + 28 (client)                   |
| `npm run build`         | rc0                                          |
| `npm run format:check`  | rc0                                          |

## Phase log

### Phase 1 — Structure & file audit

- Confirmed model layer: `server/src/models/*.ts` are **Prisma-backed shims** (`export const X = scoped(prisma.x)`);
  Mongoose `Schema` objects survive only for legacy migration scripts (`migrate-legacy.ts`, `migrate-inventory.ts`).
  → Not dead code; cannot delete. Mongoose remains a runtime dep of the migration path only.
- Root cleanup candidates identified (pending evidence check): `body.html`, `body2.html`, `body3.html`, `neon.ts`, oversized PNGs.

(continued below)

### Phase 2 — Security audit (completed)

- Reviewed auth/session handling, branch scoping, RBAC on routes, webhook surface, CORS/helmet, env/secrets, and dependency advisories.
- **FIXED P0** `server/src/routes/branches.ts`: added `requireRole("owner")` to branch POST/PUT/DELETE. Branch creation also creates an owner account, so staff access was privilege escalation. UI already hides branch management for staff.
- **FIXED P0** `server/src/routes/cameras.ts`: changed router middleware to `authenticate, requireRole("owner")`. Previously any authenticated user could read camera records including plaintext passwords and start/stop relays.
- Verified after fixes: `npm run typecheck -w server` rc0; `npm run test -w server` 247 pass / 27 files.
- Deliberately **not** changed: `/api/warehouse/*` owner-only gate would break staff inventory flow that uses `scope='warehouse'`; documented as P2 policy issue.

### Phase 3 — File cleanup (completed)

- Evidence-checked references before deletion: dynamic imports, scripts, Docker COPY, CI/deploy refs, runtime paths.
- Removed tracked debris: `body.html`, `body2.html`, `body3.html`, `relay-server/dh-p2p/__pycache__/helpers.cpython-311.pyc`.
- Updated `.gitignore`: ignore `__pycache__/`, `*.pyc`, `relay-server/.state/`.
- Updated `.dockerignore`: exclude `.agents`, `.opencode`, `opencode-skills`, `docs`, `*.png`, `*.docx` to reduce build context.
- Confirmed `relay-server` is active (camera service + Cameras UI); kept `mediamtx.exe` pending owner decision despite 31.9 MB size.
- Preserved pre-existing staged untracking of 14 generated `server/dist/*` files; local dist regenerated by build.

### Phase 4 — Dependency audit (completed)

- `npm audit --omit=dev`: 29 vulnerabilities (16 moderate, 10 high, 3 critical). `npm audit fix --dry-run` previewed many changes; `npm audit fix --force` would introduce breaking majors. No upgrades applied.
- Noted: client uses hoisted `vitest` without declaring it; `@types/qrcode` misplaced in server runtime deps; root `@neon/env` appears unused; `engines-strict` is non-standard; `postinstall` masks failures with `|| true`.
- Kept `prisma` as runtime dep because Docker/Render start commands run `prisma migrate deploy`.
- Kept `mongoose` because legacy migration scripts still import it.

### Phase 5 — Database / architecture / performance (completed)

- Reviewed Prisma schema/indexes, migrations, sync change log, bill number generation, stock decrement paths, dashboard/report aggregation, cache key design, and connection config.
- Pending production migration remains `20261205000000_incremental_sync`; not applied by this audit.
- `pruneSyncChanges()` exists but has no runtime caller; documented P1/P2.
- Camera relay expects `relay-server/` filesystem paths; Docker image excludes relay-server; documented as blocked for Docker/Render.
- Build chunk sizes captured: client Cameras 604 KB minified/189 KB gzip, Dashboard 488 KB/135 KB gzip, pdf vendor 447 KB/146 KB gzip; no bundle refactor applied.

### Phase 6 — Deliverables (completed)

- Created/updated: `COMPLETE_CODEBASE_AUDIT.md`, `FILE_CLEANUP_REPORT.md`, `DEPENDENCY_AUDIT.md`, `ARCHITECTURE_REVIEW.md`, `DATABASE_OPTIMIZATION_REPORT.md`, `SECURITY_AUDIT.md`, `FUNCTIONAL_TEST_REPORT.md`, `PERFORMANCE_REPORT.md`, `PRODUCTION_READINESS_REPORT.md`, `AI_WORK_LOG.md`.

### Final local validation (after edits/cleanup)

| Check                  | Result                                               |
| ---------------------- | ---------------------------------------------------- |
| `npm run typecheck`    | PASS                                                 |
| `npm run lint`         | PASS (0 errors, 138 warnings)                        |
| `npm run test:all`     | PASS (247 server + 28 client)                        |
| `npm run build`        | PASS                                                 |
| `npm run format:check` | PASS (rechecked after all deliverables were written) |

### Evidence boundaries

- **Local-tested**: all above commands, code diff review, file reference checks.
- **Production-config pending**: Render/Neon env, R2 backup config, cron, Meta handoff, pending migration, RBAC policy decision for warehouse, camera relay deployment.
- **Production-verified**: none in this session. Prior session had read-only Neon version/migration check and local backup E2E on PG18.7/PG17.

### Git discipline

- No commits, no reset, no force-push, no production migration/deletion. All pre-existing staged/unstaged changes preserved.

---

## P1 — Transaction integrity remediation (2026-12-08)

- Implemented atomic inventory stock checks/deductions (branch-scoped conditional `UPDATE ... WHERE quantity >= n`), duplicate-line aggregation, transactional order creation with persisted `OrderStockItem`, atomic status/delete claims, generic-edit status guard, and atomic shop + warehouse `adjustStock`.
- Replaced race-prone `count + 1` bill numbering with an atomic DB counter (`bill_number_counters`, `INSERT … ON CONFLICT … RETURNING`), additive migration `20261208120000_bill_number_counter` seeded from existing bills; format/scope unchanged; existing bills never renumbered.
- Added real-DB concurrency suite `server/test/transaction-integrity.test.ts` (15 tests) on a disposable PostgreSQL 16 container (`kmj_tx_test`, port 55432); **15/15 pass, repeated 3×**.
- Migration seed verified via SQL replay: counters seeded from canonical bills, legacy numbers ignored, existing bills unchanged (rolled back).
- Validation: typecheck PASS, lint PASS, `test:all` PASS (247 server + 28 client), build PASS, format:check PASS, `prisma validate` PASS.
- Reports: `INVENTORY_CONCURRENCY_REPORT.md`, `BILL_NUMBERING_REPORT.md`, `TRANSACTION_INTEGRITY_REPORT.md`, `TRANSACTION_TEST_REPORT.md`, `TRANSACTION_INTEGRITY_WORK_LOG.md`.
- Production: new migration **pending**; no production DB/credentials/migrations touched.
- Residual: create-idempotency for orders/bills without a visit, order-edit quantity reconciliation, delivery payment second transaction, warehouse vs shop stock domains.
