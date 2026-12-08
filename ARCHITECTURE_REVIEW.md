# Architecture Review

Date: 2026-12-08  
Scope: runtime structure, boundaries, tenancy, state/caching, deployment shape. Evidence from code reads + passing local tests/build.

## System shape
- **Monorepo (npm workspaces)**: `client/` (React+Vite), `server/` (Express+TS+Prisma), `warehouse/` (React+Vite), `backup/` (ops), `relay-server/` (camera relay assets).
- **Runtime API**: Express app (`server/src/app.ts`) mounts `/api/*` routes (`server/src/routes/index.ts`) with `optionalAuth` + `branchScope` + `syncRecorder` globally on `/api`.
- **DB**: PostgreSQL via Prisma (`server/src/db/prisma.ts`). Runtime does not connect Mongoose.
- **Cache**: Redis optional (`server/src/services/cache.ts`) with in-memory fallback for rate-limit store; route cache middleware exists (`server/src/middleware/cache.ts`).
- **Realtime/events**: WhatsApp webhook/worker modules; sync change log for incremental client invalidation.

## Component boundaries

| Component | Responsibility | Evidence | Assessment |
|---|---|---|---|
| `server/src/routes/*` | HTTP routing/validation wiring | Route files mount controllers/services | Mostly thin; some routes contain policy decisions (good place for RBAC). |
| `server/src/services/*` | Business logic/data access | order/bill/inventory/auth/etc. | Reasonable service layer; some large services (`inventory.service.ts`) mix concerns. |
| `server/src/models/*` | Prisma delegate shim (`scoped(prisma.*)`) | model files export `scoped(prisma.x)` | Good tenancy boundary; legacy Mongoose schema fragments remain for migration scripts only. |
| `server/src/middleware/branch.ts` | Branch resolution + request context | sets `req.branchId` and ALS context | Core tenancy control point. |
| `server/src/middleware/cache.ts` | Response caching + invalidation helpers | key includes user/role/branch/path | Better than naive URL cache; invalidation still manual in places. |
| `client/src/*`, `warehouse/src/*` | Separate SPA frontends | Vite builds, API clients | Clear separation; both built and served by server in prod. |

## Data/tenancy model
- Prisma models include `branchId` across tenant data (`schema.prisma` shows `branchId` + indexes on customers/orders/bills/etc.). 
- `scoped()` enforces `branchId` from ALS request context for CRUD calls and throws on missing scope.
- **Risk**: raw `prisma.*` usage (bypassing `scoped()`) exists where needed (e.g., auth/service internals) — acceptable only when carefully justified; needs periodic audit.

## Key findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P1 | `server/src/routes/warehouse.ts` | Warehouse routes require authentication but not owner/staff role constraints; any authenticated user can access/mutate warehouse endpoints directly. | `router.get/post/put/delete` handlers use `authenticate` only; no `requireRole`. `server/src/routes/index.ts` mounts under `/api/warehouse`. | Add explicit role policy (likely owner/staff as intended by product) and tests. Confirm before tightening because UI uses warehouse-scope endpoints. | No. | Code inspection only. |
| P1 | `server/src/routes/communications.ts` (policy), `server/src/routes/index.ts` | Communications surface is large and sensitive (WhatsApp messaging). Needs explicit RBAC review per endpoint. | Route exists; controller/service stack handles templates/campaigns/logs. (Not fully enumerated here.) | Audit each communications endpoint for owner-only vs staff-allowed; add tests. | No. | Not tested. |
| P2 | `server/src/services/order.service.ts`, `server/src/services/bill.service.ts` | Order/bill creation has non-atomic stock decrement vs order/bill write paths (see DB report). | `createOrder` checks stock then creates order; decrement happens after create (and has TODO). Bill number uses count+retry, not DB sequence. | Wrap critical flows in Prisma transactions with row locking/atomic updates. | No. | Existing tests pass but do not prove concurrency safety. |
| P2 | `server/src/app.ts` | Helmet CSP is disabled (`contentSecurityPolicy: false`). | `app.ts` configures helmet with CSP disabled. | Enable CSP with explicit allowlist for SPA/assets/camera streams as needed. | No. | Not changed. |
| P2 | `server/src/index.ts` / server startup | WhatsApp worker starts in-process (`startWhatsAppWorker()`) when enabled. | `index.ts` starts worker; webhook/worker share process lifecycle. | Acceptable for small deployment; document single-worker/lease expectations for multi-instance Render scale. | No. | Code inspection. |
| P2 | `client/src/api.ts` | Token storage uses `localStorage` (access/refresh). | `api.ts` TOKEN_KEYS use localStorage. | Standard SPA tradeoff; mitigate with short access TTL, strict CSP, and no sensitive data in URLs. Consider HttpOnly cookie refresh if threat model requires. | No. | Existing client tests pass. |
| P3 | `server/src/services/*` | Mixed legacy naming (`prisma` import also named/used as `mongoose` in some services like `inventory.service.ts`). | `inventory.service.ts` imports `{ prisma as mongoose }` and uses `$transaction`. | Rename for clarity to avoid future mistaken Mongoose assumptions. | No. | Typecheck passes. |
| P3 | repo root | Monorepo contains operational artifacts/docs at root (reports, images, docx) mixed with app code. | root listing. | Move non-runtime artifacts under `docs/` or `assets/` with index. | Partial (docs exist) / not moved. | N/A. |

## Deployment shape
- `Dockerfile`: multi-stage build from source, copies `server/dist`, `client/dist`, `warehouse/dist`, runs `prisma migrate deploy && node dist/index.js`.
- `render.yaml`: build command runs workspace builds; start command `npm start` (root start delegates to server). 
- `.dockerignore` excludes `relay-server`, env files, node_modules, dist.
- Camera relay is filesystem/process based (`server/src/services/camera.service.ts`) and expects `relay-server/` beside server source tree; **container image does not copy relay-server**. Camera relay therefore cannot work in current Docker/Render image unless deployed differently.

## Boundaries to preserve
- Keep Prisma/branch scoping as the tenancy boundary.
- Keep WhatsApp provider behind config (`WHATSAPP_PROVIDER=mock` default).
- Keep backup scripts isolated under `backup/` with explicit env.
