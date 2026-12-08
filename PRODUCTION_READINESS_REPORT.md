# Production Readiness Report

Date: 2026-12-08  
Scope: deployment, migrations, backup/restore, config, security, observability, and operational readiness. Supersedes earlier backup-only wording with whole-repo audit context.

## Status: **NOT PRODUCTION-READY (locally verified controls only)**

Locally verified:
- Typecheck, lint, tests (`npm run test:all` 247 server + 28 client), build, format pass after audit fixes.
- Two P0 auth fixes applied (branch mutations owner-only; cameras owner-only).
- Backup/restore system previously E2E-verified locally on PostgreSQL 18.7 and 17 (prior session evidence; not rerun this session).

Production-config pending / not verified:
- Render/Neon production env, cron wiring, R2 creds, restore drill, migration application, WhatsApp Meta handoff, camera relay deployment model.

## Readiness matrix

| Area | Status | Evidence | Required before production |
|---|---|---|---|
| Code validation (local) | PASS | typecheck/lint/test:all/build/format all rc0 | Keep CI green on same commands. |
| Branch mutation RBAC | PASS (local) | `server/src/routes/branches.ts` now requires owner for POST/PUT/DELETE | Add negative API tests; deploy. |
| Camera RBAC | PASS (local) | `server/src/routes/cameras.ts` now `router.use(authenticate, requireRole('owner'))` | Add negative tests; handle plaintext camera secret storage. |
| Warehouse RBAC policy | NEEDS DECISION | `server/src/routes/warehouse.ts` uses authenticate only; staff inventory flow depends on warehouse-scope endpoints | Define/encode intended role matrix and tests. |
| DB migration `20261205000000_incremental_sync` | PENDING | 7 migration dirs, 6 applied; prior read-only prod check: pending, `sync_changes` absent | Review SQL, schedule approved deploy (`prisma migrate deploy`), verify table + indexes. |
| Sync change pruning | NOT READY | `pruneSyncChanges()` exists but no runtime caller | Schedule prune job before table growth accumulates. |
| Backup/restore | PARTIAL | Prior local E2E PASS on PG18.7/17; scripts/docs present | Configure R2/Render cron secrets, run real restore drill, record evidence. |
| Secrets / credential hygiene | ACTION REQUIRED | Prior audit noted exposed Neon credential; do not print here. `.gitignore` now blocks prod env patterns. | Rotate exposed credential; confirm Render env vars; audit git history exposure handling. |
| Dependency vulnerabilities | OPEN | npm audit reports 29 vulns (16 moderate/10 high/3 critical) | Triage and patch runtime highs first (mongoose, dompurify/jspdf path, body-parser/qs chain). |
| Camera relay deployment | BLOCKED FOR DOCKER/RENDER | `camera.service.ts` expects `relay-server/` filesystem; `.dockerignore` excludes relay-server; Docker image does not copy it | Either package relay in image (and include binaries/config safely) or disable camera feature in cloud. |
| WhatsApp production mode | PENDING | config defaults to `mock`; Meta env vars documented but not production-verified | Complete Meta handoff, verify webhook signatures/tokens in staging/prod. |
| CSP / browser hardening | OPEN | Helmet CSP disabled in `app.ts`; tokens in localStorage | Enable CSP allowlist; review token storage threat model. |
| Request limits | OPEN | JSON body limit 25mb | Reduce to required minimum. |
| Multi-instance behavior | RISK | in-process WhatsApp worker; in-memory cache/rate-limit fallback when Redis absent | Configure Redis; define single-worker/lease strategy before horizontal scale. |

## Production deploy prerequisites (manual)
1. Rotate any exposed DB/Neon credential (external console action).
2. Confirm Render env vars: `DATABASE_URL`, `DATABASE_URL_UNPOOLED` (if used), JWT secrets, CORS, WhatsApp/Meta secrets as needed, Redis URL if scaling.
3. Review and apply pending Prisma migration during controlled deploy window.
4. Configure backup `.env.backup` / Render cron secrets for R2; run one real backup + restore drill to a disposable DB.
5. Verify `/api/health`, `/api/ready`, login, branch switch, order/bill flow, and RBAC denials in staging.
6. Decide camera relay strategy for cloud (current Docker image excludes relay assets).

## Rollback notes
- App code: redeploy previous image/commit.
- Migration `20261205000000_incremental_sync`: forward-only by default; take Neon snapshot/backup before apply.
- Auth fixes: if unexpected 403s occur for legitimate owner flows, verify role claims/token freshness before reverting.

## Evidence references
- `SECURITY_AUDIT.md`
- `DATABASE_OPTIMIZATION_REPORT.md`
- `DEPENDENCY_AUDIT.md`
- `FILE_CLEANUP_REPORT.md`
- `FUNCTIONAL_TEST_REPORT.md`
- `PERFORMANCE_REPORT.md`
- `PRODUCTION_DEPLOYMENT_CHECKLIST.md` (pre-existing checklist)
