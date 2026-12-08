# Performance Report

Date: 2026-12-08  
Scope: local build output sizes, request caching, DB query patterns, worker/queue behavior. No production profiling/EXPLAIN was run.

## Build output (local, after final build)
- Client dist total: ~3.81 MB; largest assets: `Cameras-*.js` 604 KB (189 KB gzip), `Dashboard-*.js` 488 KB (135 KB gzip), `vendor-pdf-*.js` 447 KB (146 KB gzip), `vendor-html2canvas-*.js` 201 KB (48 KB gzip).
- Warehouse dist total: ~1.18 MB; largest: `jspdf.plugin.autotable-*.js` 447 KB, `html2canvas.esm-*.js` 201 KB, `vendor-react-*.js` 163 KB.
- Vite emitted a chunk-size warning for client chunks >500 KB (`Cameras`, `Dashboard`, `vendor-pdf`).
- Server dist total: ~2.34 MB (generated locally; kept out of Git).

## Findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P2 | `client/src/pages/Cameras.tsx` / Vite chunks | Camera page chunk is >500 KB minified. | Build output: `Cameras-51445751.js` 604.23 kB minified, 189.14 kB gzip. | Lazy-load camera-only dependencies/players; code-split HLS/QR workers if present. | No. | Build passes but warns. |
| P2 | `client/src/pages/Dashboard.tsx`, `client/src/components/DashboardCharts.tsx` | Dashboard chunk is large. | Build output: 487.92 kB minified, 135.41 kB gzip. | Split chart library imports; render above-the-fold summary first. | No. | Build passes. |
| P2 | `client/src/*`, `client/vite.config.*` | PDF/html2canvas vendors are heavy. | `vendor-pdf` 446.55 kB and `vendor-html2canvas` 200.91 kB in client build. | Dynamic import only in print/export routes; verify no eager import chain. Existing report/print chunks already lazy in places. | No. | N/A. |
| P2 | `server/src/services/bill.service.ts` | Count-based bill numbering can serialize/retry under load. | `bill.count()` + retry create loop. | Use atomic DB counter/sequence. | No. | Tests pass, no load test. |
| P2 | `server/src/services/order.service.ts`, `inventory.service.ts` | Stock check/decrement not atomic with order write; under concurrency may require retries. | Code trace in DB report. | Transaction + conditional decrement. | No. | No concurrency test. |
| P2 | `server/src/services/dashboard.service.ts` | Dashboard/report queries may fan out and fetch more rows than needed. | Prior DB report §3.2/3.3. | SQL aggregation + pagination + query metrics first. | No. | N/A. |
| P2 | `server/src/services/sync.service.ts` | `sync_changes` grows until pruning scheduled. | `pruneSyncChanges()` exists but no runtime caller. | Schedule daily prune; monitor table size. | No. | N/A. |
| P2 | `server/src/services/cache.ts`, `middleware/cache.ts` | Redis optional; in-memory fallback means separate instances do not share cache/rate-limit state. | Env comment: Redis optional; fallback in rateLimitStore/cache. | For multi-instance Render, configure Redis; document single-instance limits. | No. | N/A. |
| P3 | `server/src/whatsapp/worker.ts` | Worker concurrency configurable; ensure bounded to avoid DB/API saturation. | `WHATSAPP_MAX_WORKER_CONCURRENCY` env present; worker loop uses timers. | Set conservative production value; monitor failures. | No. | N/A. |
| P3 | `client/src/hooks/*cache*` | Client cache/IndexedDB layers add complexity; no perf regression tests. | hooks present in `client/src/hooks/`. | Add perf/memory checks if optimizing. | No. | Client tests pass. |

## Optimizations already in place (do not regress)
- Server response cache supports ETag/304 and canonical query key with volatile params filtered (`cache.ts`).
- Client deduplicates in-flight GET requests (`inflightGetRequests` in `client/src/api.ts`).
- Tenant-scoped model delegates are thin Prisma proxies (no N+1 introduced by model shim itself).
- Lazy route chunks exist in both SPA builds.

## Conclusion
No production performance regression was introduced. Current hot spots are large optional feature chunks and concurrency-sensitive write paths; neither was changed in this audit, and both need measurement before refactor.
