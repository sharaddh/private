# Complete Codebase Audit

Date: 2026-12-08  
Repo: `D:\123` (KMJ Optical ERP)  
Branch: `neon-service` (latest commit `09c28d7a neon configurations`)  
Auditor mode: local static/runtime audit + existing automated tests/builds. No production mutations.

## 1. What was inspected

| Area | Evidence |
|---|---|
| Repo structure / Git state | `git status --short`, file inventory, tracked-file counts |
| Frontend apps | `client/` and `warehouse/` source/config/build outputs |
| Backend API | `server/src/app.ts`, routes, middleware, services, validators, DB config |
| Data model | `server/prisma/schema.prisma`, migrations list, sync service |
| Auth/tenancy | `auth.service.ts`, `middleware/auth.ts`, `middleware/branch.ts`, `utils/scope.ts` |
| Security-sensitive routes | branches, cameras, warehouse, webhooks, communications, settings |
| Dependencies | manifests + `npm audit --omit=dev` + dry-run fix preview |
| Build/test health | typecheck, lint, `test:all`, build, format:check |
| Deploy/backup | Dockerfile, render.yaml, backup scripts/docs, prior backup E2E evidence |

## 2. What is broken / unsafe

### P0 (fixed locally)
- **Branch privilege escalation** — `server/src/routes/branches.ts`: POST/PUT/DELETE were callable by any authenticated user; fixed by adding `requireRole("owner")`.
- **Camera API exposure** — `server/src/routes/cameras.ts`: camera CRUD/relay endpoints were callable by any authenticated user and returned plaintext camera passwords; fixed by owner-gating the router.

### P1 (open)
- **Plaintext camera credentials at rest/in relay args** — `server/prisma/schema.prisma`, `server/src/services/camera.service.ts`.
- **Warehouse RBAC under-specified** — `server/src/routes/warehouse.ts` uses `authenticate` only; cannot owner-gate blindly because staff warehouse-scope flow depends on it.
- **Concurrent bill number race** — `server/src/services/bill.service.ts` count+retry pattern.
- **Order stock decrement not atomic with order creation** — `server/src/services/order.service.ts`, `server/src/services/inventory.service.ts`.
- **Dependency vulnerabilities** — npm audit: 29 vulns (16 moderate, 10 high, 3 critical) including mongoose/dompurify/tinypool/body-parser chain.
- **Pending prod migration not applied / sync pruning unscheduled** — `20261205000000_incremental_sync` pending on prod (prior read-only check); `pruneSyncChanges()` not wired.

## 3. What is unnecessary / cleanup candidates

| Item | Status |
|---|---|
| `body.html`, `body2.html`, `body3.html` | Removed (tracked debris, no references). |
| `relay-server/dh-p2p/__pycache__/helpers.cpython-311.pyc` | Removed from Git; `__pycache__/`/`*.pyc` ignored. |
| `server/dist/**` tracked outputs | Untracked in staging (kept locally; regenerated on build). |
| `relay-server/bin/mediamtx.exe` (31.9 MB) | **Not removed** — large binary, feature-adjacent; owner decision needed. |
| Root PNG/PDF/DOCX marketing artifacts | **Not removed** — unreferenced but may be business collateral; owner decision needed. |
| Legacy one-off scripts (`clear-falka.ts`, `fix-branch-migration.ts`, `migrate-branches.ts`) | Keep; manual/legacy. |
| `neon.ts` | Keep; legitimate Neon IaC config. |

## 4. What was removed

Safe removals only (this session):
- Deleted tracked: `body.html`, `body2.html`, `body3.html`, `relay-server/dh-p2p/__pycache__/helpers.cpython-311.pyc`.
- Updated `.gitignore` to ignore `__pycache__/`, `*.pyc`, `relay-server/.state/`.
- Updated `.dockerignore` to exclude `.agents`, `.opencode`, `opencode-skills`, `docs`, `*.png`, `*.docx`.
- Preserved prior staged cleanup: 14 `server/dist` tracked files removed from index.

No code/features/migrations/backups/production resources deleted.

## 5. What was optimized / hardened

- RBAC hardening: owner-only branch mutations; owner-only camera router.
- Audit trail created: `AI_WORK_LOG.md` + all required reports.
- Hygiene: removed tracked response/bytecode debris; improved ignore rules; Docker build context exclusions tightened.

## 6. What remains incomplete

- Warehouse endpoint RBAC policy design + tests.
- Camera secret encryption/redaction.
- Atomic bill numbering and stock-order transaction redesign.
- Dependency upgrade campaign (separate PRs, tested).
- Schedule `pruneSyncChanges()` and apply pending sync migration through approved deploy.
- CSP enablement, body-limit reduction, token-storage hardening review.
- Production restore drill / R2 / Render cron / Meta handoff / camera relay deployment decision.
- Negative RBAC API tests for branch/camera/warehouse.

## 7. Tests performed

| Test | Result |
|---|---|
| `npm run typecheck` | PASS (client/server/warehouse) |
| `npm run lint` | PASS, 0 errors / 138 warnings |
| `npm run test:all` | PASS, 247 server + 28 client tests |
| `npm run build` | PASS (client + warehouse + server; Prisma generate) |
| `npm run format:check` | PASS |
| `npm audit --omit=dev` | REPORT ONLY — 29 vulns (16 moderate / 10 high / 3 critical) |
| Browser E2E / prod smoke / restore drill rerun | NOT RUN |

## 8. Git changes made

**Modified (audit-related):** `.dockerignore`, `.gitignore`, `server/src/routes/branches.ts`, `server/src/routes/cameras.ts`, `PRODUCTION_READINESS_REPORT.md`, `AI_WORK_LOG.md` (plus pre-existing user/staged work preserved).

**Deleted (safe):** `body.html`, `body2.html`, `body3.html`, `relay-server/dh-p2p/__pycache__/helpers.cpython-311.pyc`.

**Staged pre-existing deletions preserved:** 14 `server/dist/*` files.

**New audit deliverables:** `AI_WORK_LOG.md`, `FILE_CLEANUP_REPORT.md`, `DEPENDENCY_AUDIT.md`, `ARCHITECTURE_REVIEW.md`, `DATABASE_OPTIMIZATION_REPORT.md`, `SECURITY_AUDIT.md`, `FUNCTIONAL_TEST_REPORT.md`, `PERFORMANCE_REPORT.md`, `PRODUCTION_READINESS_REPORT.md`, `COMPLETE_CODEBASE_AUDIT.md`.

No commits created. No reset/force-push.

## 9. Production risks

- **Do not deploy without** reviewing role-policy impact (branch/camera now owner-only; verify no legitimate staff workflow depends on them).
- **Pending migration** (`20261205000000_incremental_sync`) must be applied through approved process only; backup/snapshot first.
- **Credential rotation required** for previously exposed Neon credential (external action; not handled here).
- **Camera relay will not run in current Docker/Render image** (relay-server excluded/not copied).
- **Dependency vulns remain**; patch in tested PRs.
- **No CSP / large body limit / localStorage tokens** remain risk-accepted until hardened.

## 10. Prioritized roadmap

### P0 — Immediate (security/correctness)
- [x] Gate branch mutations to owner (`server/src/routes/branches.ts`). **Local-tested.**
- [x] Gate camera routes to owner (`server/src/routes/cameras.ts`). **Local-tested.**
- [ ] Rotate exposed Neon credential; verify Render secrets. **External/manual.**
- [ ] Review/apply pending sync migration in controlled deploy with backup. **Manual/prod.**

### P1 — High (data integrity / exposure)
- [ ] Encrypt/redact camera passwords; avoid plaintext in DB/API/process args.
- [ ] Make bill number generation atomic (DB sequence/counter transaction).
- [ ] Make order stock check+decrement atomic (`$transaction`, conditional decrement).
- [ ] Define and enforce warehouse route RBAC matrix; add negative API tests.
- [ ] Patch runtime dependency highs (mongoose, dompurify/jspdf, qs/body-parser chain) in tested PRs.

### P2 — Medium (operability / hardening)
- [ ] Schedule `pruneSyncChanges()` retention job.
- [ ] Add CSP allowlist; reduce JSON body limit.
- [ ] Decide camera relay deployment model for cloud (package/sidecar/disable).
- [ ] Configure Redis for multi-instance cache/rate-limit consistency.
- [ ] Add API RBAC regression tests (owner/staff/unauth).
- [ ] Add concurrency tests for billing/stock.
- [ ] Fix manifest hygiene (`@types/qrcode` placement, unused `@neon/env`, `engines-strict`, postinstall `|| true`).

### P3 — Low (maintainability / performance)
- [ ] Code-split/lazy-load heavy client chunks (Cameras/Dashboard/PDF/html2canvas).
- [ ] Rename `prisma as mongoose` leftovers in services for clarity.
- [ ] Move root marketing/docs artifacts to `docs/assets/` or external storage (owner decision).
- [ ] Decide fate of tracked `relay-server/bin/mediamtx.exe` (LFS/release artifact/remove).
- [ ] Clean legacy one-off scripts after owner confirmation.

### P4 — Strategic
- [ ] Add browser E2E smoke suite for critical flows (login, branch switch, create order/bill, inventory).
- [ ] Add production observability dashboards/alerts (slow queries, worker failures, backup freshness, sync lag).
- [ ] Plan Prisma major upgrade separately with migration test matrix.
- [ ] Formalize threat model for tokens/sessions and WhatsApp webhook operations.
