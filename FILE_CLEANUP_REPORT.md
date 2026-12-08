# File Cleanup Report

Date: 2026-12-08  
Scope: tracked/untracked file audit (safe, evidence-based). No production resources touched.

## Summary
- **Inspected**: root artifacts, `server/dist` tracking, `relay-server` tracked binaries/cache, docs, build outputs, env files.
- **Removed (this session, safe/evidenced)**: 3 captured HTTP response files + 1 tracked Python bytecode file.
- **Staged (pre-existing, preserved)**: 14 generated `server/dist` files removed from Git index (kept locally).
- **Not removed (needs decision / referenced)**: `relay-server/bin/mediamtx.exe` (large binary but feature-referenced), root PNG/doc/media artifacts, legacy migration scripts.

## Findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P2 | `body.html`, `body2.html`, `body3.html` | Captured HTTP response debris committed to repo; no code/build/CI/Docker references. | `git ls-files body*.html` returned tracked; `git grep -n "body.html|body2.html|body3.html" -- . ':!body*.html'` returned no refs. File contents are raw HTTP 401/HTML responses. | Delete tracked debris; prevent recurrence via review. | **Yes (removed).** | `git status` shows `D body.html/body2.html/body3.html`; typecheck/build/tests still pass. |
| P2 | `relay-server/dh-p2p/__pycache__/helpers.cpython-311.pyc` | Tracked Python bytecode cache; environment-specific, should not be versioned. | `git ls-files relay-server` listed `.pyc`; no runtime references to `.pyc`; `.gitignore` had no `__pycache__` rule. | Remove tracked `.pyc`; ignore `__pycache__/` and `*.pyc`. | **Yes (removed + ignored).** | `git status` shows deletion; `.gitignore` now ignores `__pycache__/`, `*.pyc`, `relay-server/.state/`. |
| P2 | `server/dist/**` (14 files) | Generated TypeScript build output was tracked in Git, causing drift/noise. | `git status` showed staged deletions from prior cleanup; `server/dist` is produced by `npm run build -w server` (`tsc`); Docker/Render build from source (`Dockerfile` copies source, runs build). | Keep untracking; keep local dist ignored by existing `dist` rule. | **Yes (staged pre-existing).** | `npm run build` regenerated local `server/dist`; typecheck rc0. |
| P3 | `relay-server/bin/mediamtx.exe` (31,866,880 bytes) | Large Windows binary tracked in repo; bloats clone/history. | `git ls-files relay-server` shows tracked binary; `server/src/services/camera.service.ts` references `relay-server` paths (`RELAY_DIR`, `mediamtx.base.yml`, `dh-p2p`) but **does not reference `mediamtx.exe` directly**; Dockerfile/.dockerignore exclude relay-server (`.dockerignore: relay-server`). | **Do not delete blindly.** Decide: move to release asset/download step or Git LFS if camera relay is used on Windows; otherwise remove from repo. Keep until owner confirms camera relay deployment model. | No (needs product decision). | N/A. |
| P3 | `KMJ ERP Operations Dashboard.png`, `KMJ ERP Optical Retail.png`, `KMJ ERP System Architecture.png`, `KMJ ERP WhatsApp.png`, `KMJ Optical Operations Showcase.pdf`, `KMJ WhatsApp Setup.docx` | Large root marketing/doc artifacts; no code/runtime references found. | `git grep` for filenames/README refs returned none. Files are unreferenced in code/CI/Docker. | Confirm with owner; move to external docs/storage or `docs/assets/` if needed. Not safe to auto-delete without confirmation (may be business collateral). | No. | N/A. |
| P3 | `opencode-skills/` (untracked dir) | Local vendor/skills clone present in workspace; not tracked. | `git status --short` did not show it tracked; `.gitignore` contains `opencode-skills/` (local change present). | Keep ignored/untracked; do not commit. | Partially (ignored rule present). | N/A. |
| P3 | `server/src/scripts/clear-falka.ts`, `fix-branch-migration.ts`, `migrate-branches.ts` | One-off/legacy operational scripts; potentially stale but may have historical/manual use. | No runtime imports; no package.json script refs found by grep. Names indicate one-time migration/fix tasks. | Keep, but label as manual/legacy in docs; do not delete without owner confirmation. | No. | N/A. |
| Info | `neon.ts` | Appears orphaned at glance but is valid Neon IaC config. | References only in `.agents/skills/neon-*` docs; content defines `defineConfig` for branch `neon-service`. | **Keep.** Not dead code. | N/A. | N/A. |
| Info | `body` files vs `relay-server/.state/` | Runtime relay state dir can reappear. | `camera.service.ts` uses `relay-server/.state`; not ignored before. | Ignored `.state/` directory. | **Yes (ignore rule).** | N/A. |

## Files not deleted (evidence insufficient / risky)
- `relay-server/**` (except `.pyc`): referenced by camera service and camera UI.
- `server/src/migrations/*` and `server/prisma/migrations/*`: migration history.
- `backup/**`: backup system.
- `scripts/*.mjs`: referenced by package scripts / operational use.
- Root docs/spec reports: may be business/process documentation.

## Validation after cleanup
- `npm run typecheck` �o" (local)
- `npm run build` �o" (local)
- `npm run test:all` �o" (local, 247 server + 28 client)
- `npm run format:check` �o" (local)
