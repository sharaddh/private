# Dependency Audit

Date: 2026-12-08  
Scope: root/client/server/warehouse manifests, lockfile presence, install/build/test evidence. No dependency upgrades applied.

## Summary
- Lockfile present: `package-lock.json` (root). Workspaces use npm workspaces.
- `npm audit --omit=dev`: 29 vulns (16 moderate, 10 high, 3 critical) reported by npm audit (includes some dev-path packages; see details).
- **No automatic `npm audit fix` applied** (dry-run showed lockfile/dep changes including `prisma`/`mongoose` bumps and major vitest/react-router fix paths). Changes require review.
- One manifest inconsistency fixed earlier? no — only noted.

## Findings

| Severity | File path | Problem | Evidence | Recommendation | Fixed? | Test evidence |
|---|---|---|---|---|---|---|
| P1 | `package.json`, `server/package.json`, `package-lock.json` | Vulnerable dependency graph reported by npm audit (high/critical include `mongoose`, `dompurify`, `cross-spawn` chain, `qs/body-parser` chain, `vitest/tinypool` chain, `@prisma/config`/`effect` chain). | `npm audit --omit=dev` reported 29 vulns (16 moderate/10 high/3 critical). Direct/high examples: `mongoose 7.0.0-7.8.13` (high), `dompurify <=3.4.18` (high, via jspdf), `prisma` fix path suggests major 7.10.1. | Triage by runtime exposure: patch `mongoose` within 7.x, update `jspdf/dompurify` path, evaluate `qs/body-parser` via express updates, handle vitest/tinypool as dev-only major upgrade in isolated PR. Do not `npm audit fix --force` blindly. | No. | `npm audit` command output captured locally; no upgrades applied. |
| P2 | `client/package.json` | `client` test script uses `vitest` but `vitest` is not declared in client devDependencies (relies on hoisted/root install). | `client/package.json` scripts: `"test": "vitest run"`; `client/node_modules/vitest` absent; root has `vitest`. | Add `vitest` as client devDependency (or explicit workspace reference strategy) to make package locally truthful. | No. | `npm run test:all` passes due to hoisting (local). |
| P2 | `server/package.json` | `@types/qrcode` is in `dependencies` (types package shipped as runtime dep). | `server/package.json` dependencies include `"@types/qrcode": "^1.5.6"`. | Move to `devDependencies`. | No. | Typecheck/build pass currently (local). |
| P2 | `package.json` (root) | Root `postinstall` runs `npm run prisma:generate || true` and `npm --prefix client run build || true` and `npm --prefix warehouse run build || true`, hiding failures. | Root `scripts.postinstall`. | Remove `|| true` for CI/prod builds or gate behind explicit env; at minimum fail loudly in CI. Keep behavior change deliberate. | No. | Not changed; build scripts pass locally. |
| P2 | `package.json` (root) | `@neon/env` appears unused; `@neon/config` is used by `neon.ts`. | `neon.ts` imports `defineConfig` from `@neon/config`; grep shows no `@neon/env` usage. | Remove unused dep after confirming no runtime/tooling use. | No. | Not removed. |
| P3 | `package.json` (root) | Fabricated/non-standard `engines-strict` key (npm ignores; misleading). | Root manifest contains `"engines-strict": false` (non-standard). | Remove or replace with supported config (`engine-strict` in `.npmrc` if truly needed). | No. | N/A. |
| P3 | `server/package.json` | `dotenv` listed but server uses `dotenv/config` via scripts and also `zod` config; confirm necessity. | `server/src/index.ts` imports `dotenv/config`; dep is used. | Keep. | N/A (not an issue). | N/A. |
| Info | `server/package.json` | `mongoose` retained but runtime DB path is Prisma/Postgres; mongoose used by legacy migration scripts. | `server/src/db/prisma.ts` is Prisma runtime; `migrate-legacy.ts`/`migrate-inventory.ts` import mongoose. | Keep until legacy migrations retired with evidence. Track as migration-tech debt. | N/A. | Typecheck/tests pass. |

## Supply-chain / install hygiene notes
- `npm audit fix --dry-run` (no --force) would add/remove/change packages (including rimraf/keyv/mongoose/minimatch/qs-related transitive changes and prisma-related config changes) — not applied.
- `npm audit fix --force` would propose breaking majors (`prisma@7`, `vitest@4` downgrade path in audit output looked inconsistent / major-change risky, `react-router-dom@7`) — **rejected**.
- No secrets found in manifests. `.env` files are ignored; `client/.env.production` and `warehouse/.env.production` contain empty/non-secret defaults.

## Recommended dependency action order
1. Dev-only: upgrade vitest/tinypool chain in isolated PR with test run.
2. Runtime: patch mongoose 7.8.x, evaluate jspdf/dompurify upgrade.
3. Runtime transitive: update express/body-parser/qs chain via compatible framework updates.
4. Prisma: plan separately (major) with migration/testing.
5. Clean manifest hygiene (`@types/qrcode`, unused `@neon/env`, `engines-strict`, postinstall `|| true`).
