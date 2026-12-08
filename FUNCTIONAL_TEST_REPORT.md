# Functional Test Report

Date: 2026-12-08  
Scope: automated test suites, key workflow tracing, post-fix validation. No manual browser E2E or production smoke tests were run in this session.

## Automated validation (local)

| Check | Result | Evidence |
|---|---|---|
| `npm run typecheck` | PASS | client + server + warehouse `tsc --noEmit` rc0 after edits |
| `npm run lint` | PASS (warnings only) | 138 warnings (client 108, warehouse 30), 0 errors |
| `npm run test:all` | PASS | server 247 passed / 27 files; client 28 passed / 2 files |
| `npm run build` | PASS | client/warehouse Vite builds + Prisma generate + server tsc |
| `npm run format:check` | PASS | Prettier reports clean across workspaces |

## Workflow traces (code-level)

| Workflow | Path traced | Expected UI behavior | API/server path | Finding |
|---|---|---|---|---|
| Login / staff login | `client/src/pages/Login.tsx`, `StaffLogin.tsx`, `client/src/api.ts` | Tokens in localStorage, branch id stored separately | `/api/auth/login`, `/api/auth/staff-login`, `auth.service.ts` | No functional change. Tests pass. |
| Branch switching | `client/src/components/Layout.tsx`, `client/src/api.ts` | Sends `x-branch-id` / `_branch`; caches keyed by branch | `branchScope` middleware + `scoped()` model delegates | Policy issue: branch **mutation** RBAC fixed this audit. |
| Cameras | `client/src/pages/Cameras.tsx` → `/api/cameras/*` | Owner-only nav; stream/relay management | `camera.service.ts` starts `dh-p2p`, writes configs under `relay-server/` | API now owner-only; relay not available in Docker image (see Architecture). |
| Orders / bills | `client/src/pages/Orders.tsx`, `Bills.tsx` | Create order, generate bill, record payments | `order.service.ts`, `bill.service.ts`, `paymentSplits.ts` | Tests pass; concurrency/transaction gaps documented in DB report. |
| Inventory / lens stock | `client/src/pages/InventoryPage.tsx`, `warehouse/src/pages/*` | Staff warehouse-scope flow + owner warehouse app | `/api/inventory/*`, `/api/warehouse/*`, `inventory.service.ts` | Warehouse routes are authenticated but not role-restricted; owner-only gate was intentionally not added due to staff flow. |
| WhatsApp communications | `client/src/pages/Communications.tsx`, `warehouse/src/pages/*` | templates/campaigns/logs | `/api/communications/*`, `server/src/whatsapp/*` | Code-level trace only; production Meta config/handoff pending. |
| Sync/incremental refresh | `client/src/hooks/cacheStore.ts` etc. | Browser invalidates/refetches changed entities | `syncRecorder` → `sync.service.ts` | Pruning not scheduled; prod migration pending. |
| Backup/restore | `backup/backup.sh`, `backup/test/e2e.sh` | Local PG test container dump/restore | Docker compose test | Prior session: E2E PASS on PG 18.7 and PG 17; not rerun after this session's non-backup edits. |

## Security fix regression check

| Fix | What was verified | What was not verified |
|---|---|---|
| Branch mutations require owner | Typecheck, full server/client suites, diff review | Dedicated HTTP test asserting 403 for staff token |
| Camera router owner-only | Typecheck, full server/client suites, diff review | Dedicated HTTP test asserting staff denial; real HLS relay playback |

## Gaps / not covered
- No automated browser E2E suite in repo.
- Warehouse app has no test suite (only typecheck/build/lint).
- No load/concurrency tests for bill numbering or stock decrement.
- No production smoke test (intentionally avoided).
- No database migration applied in this session.

## Conclusion
Functional integrity is preserved locally: all existing automated checks pass after the two authorization fixes and cleanup. Business-critical workflows were traced but not exercised end-to-end in browser or production.
