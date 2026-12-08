# Security Audit

Date: 2026-12-08  
Scope: authn/authz, route policy, secrets/env, sensitive data, webhooks, transport/browser headers, DB access. No production credentials were read/printed or changed.

## Summary
- **Fixed this audit (local evidence)**: branch mutation RBAC escalation and camera endpoint exposure.
- **Open risks**: owner-only vs staff-only policy for several surfaces (documented; not changed without product confirmation), plaintext camera credentials, disabled CSP, large request body, localStorage tokens, dependency advisories, pending production migration.
- **Production verification**: not performed. All security fixes are locally tested only.

## Findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P0 | `server/src/routes/branches.ts` | Any authenticated user could create/update/delete branches; branch creation also creates an owner account. This is a direct privilege escalation. | Before fix, branch POST/PUT/DELETE had no `requireRole`; `createBranch()` creates owner user. Client hides branch UI for staff, but API was unprotected. | Require `owner` role on create/update/delete. | **Yes.** Added `requireRole("owner")` to branch POST/PUT/DELETE. | `npm run typecheck -w server` rc0; `npm run test -w server` 247 pass; code diff reviewed. |
| P0 | `server/src/routes/cameras.ts` | Camera list/detail/create/update/delete were available to any authenticated user and returned plaintext camera passwords. | Before fix, router used `authenticate` only. `camera.service.ts` stores `password` and passes it to relay. Camera nav hidden for staff in `client/src/components/Layout.tsx`, but API was exposed. | Gate whole camera router with `authenticate, requireRole("owner")`; still remove plaintext password at rest long-term. | **Yes (access control).** `router.use(authenticate, requireRole("owner"))`. | Same server typecheck/test runs pass; code diff reviewed. |
| P1 | `server/prisma/schema.prisma`, `server/src/services/camera.service.ts` | Camera passwords stored plaintext and passed into relay process arguments/config. | `Camera.password` field; `startRelay(... password ...)`; create/update persist raw `data.password`. | Encrypt secrets at rest (app-level envelope or DB-level), redact from API responses, mount secrets rather than CLI args where possible. Owner-only gate limits exposure but is defense-in-depth. | No. | Code inspection. |
| P1 | `server/src/routes/warehouse.ts` | Warehouse endpoints require authentication but no role restriction; direct API access is broader than UI intent. | All 27 route handlers use `authenticate` only; no `requireRole`. Client `/inventory` allows staff with `scope='warehouse'`, so owner-only gating would break a real flow. | Define explicit product policy (owner-only for admin mutation vs staff-allowed for scoped operations) and encode with RBAC tests. | No (deliberately not fixed). | Code inspection + client flow trace. |
| P1 | `package-lock.json` / manifests | Critical/high advisories in dependency graph (mongoose, vitest/tinypool, dompurify via jspdf, body-parser/qs chain, Prisma config chain). | `npm audit --omit=dev` reported 29 vulnerabilities (16 moderate, 10 high, 3 critical). | Triage per `DEPENDENCY_AUDIT.md`; patch compatible versions in PR with tests. | No. | `npm audit` local. |
| P2 | `server/src/app.ts` | Helmet CSP disabled. | `app.ts` sets `contentSecurityPolicy: false`. | Enable CSP with explicit allowlist after checking SPA/camera/HLS needs. | No. | Build/tests pass; browser CSP behavior not verified. |
| P2 | `server/src/app.ts` | JSON body limit 25mb increases memory/DoS surface. | `express.json({ limit: "25mb" })` (observed in app config). | Reduce to smallest supported payload; add stream/multipart for uploads if needed. | No. | N/A. |
| P2 | `client/src/api.ts` | Access/refresh tokens stored in localStorage; XSS could exfiltrate tokens. | TOKEN_KEYS use `localStorage`. | Keep short TTLs, CSP, sanitize rendered content; consider HttpOnly refresh cookie. | No. | Client tests pass. |
| P2 | `server/src/routes/webhooks.ts`, WhatsApp config | Webhook secret handling needs prod verification (verify token, app secret, signature check). | Routes exist; config env keys include `META_WEBHOOK_VERIFY_TOKEN`, `META_APP_SECRET`. Prior docs note Meta handoff pending. | Verify configured values in production without printing them; ensure signature verification and replay handling in integration test. | No. | Not production-verified. |
| P2 | `server/src/config.ts`, `.env.example`, `backup/.env.backup` | Secrets are env-based and env files ignored; prior audit noted an exposed Neon credential needing rotation. | `.gitignore` updated for production env patterns; no secrets printed here. Rotate via provider console. | Rotate exposed credential, update Render/Neon env vars, confirm no plaintext in docs/history. | No (external action). | Not production-verified. |
| P2 | `server/src/routes/cameras.ts` before fix + `client/src/pages/Cameras.tsx` | Staff UI hid cameras but API did not enforce; fixed server-side. | See P0 camera finding. | Add negative RBAC tests for staff token against camera/branch endpoints. | Partial (server-side fixed). | Manual diff + full test suite; no dedicated negative API test yet. |
| P3 | `server/src/middleware/cache.ts` | Cache key includes user/role/branch; good, but invalidation is manual and can stale. | `invalidateCache` called from workspace controller; no automatic invalidation for all writes. | Add cache invalidation audit/integration tests; verify no cross-user/branch cache leaks. | No. | Cache unit tests pass. |
| P3 | `server/src/middleware/syncRecorder.ts` | Change log writes on mutations; `sync_changes` migration pending in prod. | `recordChange` fire-and-forget; sync table absent in prod at prior check. | Apply migration through approved deployment only. | No. | Not production-verified. |

## Auth model notes
- Passwords hashed via bcrypt cost 10 (`auth.service.ts`).
- Refresh tokens are stateless JWTs; no server-side revocation store observed.
- Access/refresh expirations configurable (`JWT_ACCESS_EXPIRY`, `JWT_REFRESH_EXPIRY`).
- Branch scoping via middleware + ALS; `requireBranchId()` enforces presence for scoped delegates.

## Security conclusion
Authorization gaps on branch mutations and cameras were real and are now fixed locally. Remaining items are hardening/product-policy tasks, not verified production incidents. No production config, data, or secrets were changed.
