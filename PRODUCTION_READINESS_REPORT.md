# Production Readiness Report

Date: 2026-12-08
Scope: PostgreSQL backup and disaster recovery, Phase 2 production readiness audit.

## Executive summary

The local backup/restore system is verified, but production infrastructure is **not** configured. The most important finding was a hard incompatibility: the original image contained PostgreSQL **17.12** client tools while the intended Neon database is PostgreSQL **18.7**. A PostgreSQL 17 `pg_dump` cannot dump a PostgreSQL 18 server. The image and scripts were corrected and retested.

Status: **locally verified, not yet production-ready**. Production readiness depends on the manual R2, Render, secret, migration, and restore-drill steps in this report.

## Critical findings

| Finding | Evidence | Resolution |
| --- | --- | --- |
| Source is PostgreSQL 18.7 | Read-only query: `180007 \| 18.7 (3190d2f)` | Image pinned to `postgres:18.7-alpine` |
| Original image was PostgreSQL 17.12 | `pg_dump (PostgreSQL) 17.12`, `pg_restore 17.12` | Updated and rebuilt |
| PG17 client cannot dump PG18 | PostgreSQL major-version rule | Runtime check fails before dump if client major < source major |
| Migration was not applied | `_prisma_migrations` had no `20261205000000_incremental_sync` row | Documented safe apply procedure; not executed |
| `sync_changes` table was absent | `to_regclass('public.sync_changes')` returned `absent` | Migration is additive; apply before application deploy |
| A failed version command printed a connection string containing a password to the local tool output | Audit terminal output | Rotate the Neon role password before production use; see security notice |
| UTC daily-copy schedule and image timezone were inconsistent | The Render schedule is UTC while the image defaulted to `Asia/Kolkata` | Image, example environment, and runbook corrected to `TZ=UTC` |
| The active deployment endpoint is not unambiguously identifiable from repository files | `server/.env.production` contains an endpoint that does not match either currently listed production endpoint | Match Render's `DATABASE_URL_UNPOOLED` host before the first backup |

## Security notice

During the read-only version discovery, one failed command printed the full database connection string, including the password, to the local audit output. The value is not repeated here. Treat that credential as exposed:

1. Rotate the Neon database role password.
2. Update `DATABASE_URL_UNPOOLED`, `DATABASE_URL`, and the application secrets.
3. Re-run the read-only version check with the new credential only if needed.
4. Never echo environment variables or connection URLs in audit commands.

No R2, Render, or age secrets were created or exposed.

## Files inspected

- `backup/Dockerfile`
- `backup/docker-entrypoint.sh`
- `backup/lib.sh`
- `backup/backup.sh`
- `backup/restore.sh`
- `backup/retention.sh`
- `backup/encrypt.sh`
- `backup/decrypt.sh`
- `backup/verify.sh`
- `backup/preflight.sh`
- `backup/.env.backup.example`
- `backup/docker-compose.backup.yml`
- `backup/docker-compose.test.yml`
- `backup/.dockerignore`
- `backup/test/e2e.sh`
- `backup/test/seed.sql`
- `backup/test/verify-restore.sql`
- `backup/test/drill-verify.sql`
- `server/prisma/schema.prisma`
- `server/prisma/migrations/20261205000000_incremental_sync/migration.sql`
- `server/prisma/migrations/migration_lock.toml`
- `Dockerfile`
- `scripts/prisma-migrate.mjs`
- `render.yaml`
- `BACKUP_SETUP.md`, `BACKUP_CONFIGURATION.md`, `RESTORE_GUIDE.md`, `DISASTER_RECOVERY.md`
- `.gitignore`

## Changes made

### PostgreSQL compatibility

- `backup/Dockerfile` now uses `postgres:18.7-alpine`.
- `backup/Dockerfile` now uses `TZ=UTC`, matching the Render UTC cron schedule.
- Build-time assertion fails if `pg_dump` and `pg_restore` differ or are not major version 18.
- `backup/lib.sh` adds:
  - `server_version_num` and version-text queries.
  - `check_source_version`, which fails when the client major is older than the source.
  - `archive_source_major`, which reads the archive's `Dumped from database version` header.
  - `check_restore_version`, which checks `pg_restore` and the target server against the archive source major.
- `backup/backup.sh` records versions in status and runs the version check before `pg_dump`.
- `backup/restore.sh` refuses an incompatible archive/target combination unless `ALLOW_TARGET_OLDER_VERSION=1`.

### Production configuration

- Expanded `backup/.env.backup.example` with required, optional, R2, Redis, encryption, notification, and safety variables.
- Added `REQUIRE_REDIS_LOCK` so production fails closed when Redis is unavailable.
- Added `REQUIRE_STATUS_UPLOAD`; a verified backup whose `status/latest.json` publication fails is marked failed.
- Added `REQUIRE_STATUS_UPLOAD` and `REQUIRE_REDIS_LOCK` to the test compose stack.
- Added `backup/preflight.sh` and the `preflight` entrypoint command.
- Added R2 bucket-name validation, whitespace checks, HTTPS warning, bounded rclone retries, and a read-only `storage_check`.
- Added percent-decoding for Redis URL credentials and TLS `rediss://` handling.
- Added full download/checksum verification of the daily copy, not only a size check.
- Tightened R2 retention operations so delete and directory-cleanup failures are returned to the backup run instead of being silently ignored.
- Added `dailyFile`, `sourceServerVersion`, `sourceServerVersionNum`, and `pgDumpVersion` to `status/latest.json`.
- Added `backup/test/drill-verify.sql` for generic restore-drill validation.
- Updated the test stack to PostgreSQL 18.7 with support for `PG_IMAGE`, `SOURCE_PG_IMAGE`, and `TARGET_PG_IMAGE` overrides.
- Updated CI/container-facing documentation and added the five Phase 2 deliverables.

## Tests executed and results

### Compatibility

| Test | Result |
| --- | --- |
| `postgres:18.7-alpine` pull | Passed |
| Image `pg_dump --version` | `pg_dump (PostgreSQL) 18.7` |
| Image `pg_restore --version` | `pg_restore (PostgreSQL) 18.7` |
| Image `psql --version` | `psql (PostgreSQL) 18.7` |
| Read-only Neon version query | `180007 \| 18.7 (3190d2f)` |
| Migration ledger query | No `20261205000000_incremental_sync` row |
| `public.sync_changes` query | `absent` |

### Local E2E

Command:

```bash
cd backup
bash test/e2e.sh
```

Result: **E2E PASS**

Verified:

- Preflight passed.
- Backup pipeline passed with `pg_dump=18.7`, source `18.7 (180007)`.
- Hourly and daily objects uploaded.
- Hourly and daily checksums and sizes verified.
- Redis lock acquired, skipped overlap behavior, and release verified.
- Restore passed version check `archive_source=18`, `pg_restore=18.7`, target `18.7`.
- Restored counts: `prisma_migrations=7`, `customers=500`, `orders=2000`, `bills=1000`, `invoices=100`, `app_settings=3`, `tables=8`, `foreign_keys=3`, `sequence_last_value=100`, `view_rows=500`.
- Unicode content preserved.
- Non-empty target guard passed.
- Source/production target guard passed.
- Retention deletion passed.

### PostgreSQL 17 compatibility

Command:

```bash
PG_IMAGE=postgres:17-alpine bash test/e2e.sh
```

Result: **E2E PASS**

This proves the 18.7 client can dump and restore a PostgreSQL 17 source/target.

### Version guard

A disposable PG18.7 source archive was restored against a PG17.12 target.

Result: **PASS**

Observed:

```text
restore version check: archive_source=18 pg_restore=18.7 target=17.12 (170012)
ERROR: target PostgreSQL 17 is older than archive source 18; use a matching or newer target
```

### Static checks

| Check | Result |
| --- | --- |
| `bash -n` on all scripts | Passed |
| Docker image build | Passed |
| `docker compose -f backup/docker-compose.backup.yml config` | Passed |
| `docker compose -f backup/docker-compose.test.yml config` | Passed |
| `write_status` failure detection with an unwritable local status path | Passed (`STATUS_UPLOAD_FAIL_DETECTED`) |
| `backup/test/drill-verify.sql` | Passed on a disposable PostgreSQL 18.7 database |
| Redis URL credential percent-decoding | Passed (`p%40ss%3Aword` -> `p@ss:word`) |

### Not tested

- Live Cloudflare R2 upload, download, or lifecycle behavior.
- Render Cron Job runtime, timeout, region, secret files, and logs.
- Render Redis connectivity and TLS from the Cron Job.
- Production-sized restore duration and RTO.
- Application smoke tests against a restored production backup.
- Applying `20261205000000_incremental_sync` to production.
- Escrow-key decryption exercise.

## Production infrastructure status

| Item | Status |
| --- | --- |
| R2 bucket | Not created |
| R2 API token | Not created |
| R2 lifecycle rules | Not configured |
| Render Cron Job | Not created |
| Render environment/secrets | Not configured |
| Render age secret file | Not configured |
| Healthchecks.io check | Not configured |
| Backup image pushed to registry | Not done |
| Production backup | Not run |
| Production restore drill | Not run |
| Prisma migration applied | Not applied |
| Application deployment | Not performed |

## Remaining risks

1. **Credential exposure**: rotate the Neon role password as described above.
2. **R2 write permission**: preflight is read-only; the first real backup is the write test.
3. **Render runtime limit**: the first production dump duration is unknown. Measure it and increase the instance size if needed.
4. **Redis dependency**: with `REQUIRE_REDIS_LOCK=1`, a Redis outage intentionally fails backups. Monitor Redis and the healthcheck.
5. **Restore time**: production-sized restore is unmeasured; the 2-hour RTO is provisional.
6. **Key management**: escrow decryption has not been exercised in this phase.
7. **Monitoring**: `status/latest.json`, healthchecks, and bucket alerts are not yet active.
8. **Immutability**: encrypted objects can be deleted by a compromised token unless bucket versioning/object lock is enabled. R2 capabilities and cost should be reviewed.
9. **Logical backup scope**: this is not point-in-time recovery. RPO is the newest verified object.
10. **Migration**: the additive `sync_changes` migration is pending and must be applied with a verified backup.
11. **Secret file support**: confirm that the current Render plan supports secret files for Cron Jobs before relying on `AGE_IDENTITY_FILE=/etc/secrets/...`.

## Exact deployment commands

### Build and push

```bash
docker build -t ghcr.io/<org>/kmj-erp-backup:18.7 backup
docker push ghcr.io/<org>/kmj-erp-backup:18.7
```

### Preflight

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  preflight backup
```

### First manual backup

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  backup
```

### Verify objects

```bash
docker run --rm --env-file backup/.env.backup -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  verify --remote hourly/YYYY/MM/DD/kmj-erp_<run>.dump.age

docker run --rm --env-file backup/.env.backup -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  verify --remote daily/YYYY/MM/DD/kmj-erp_<run>.dump.age
```

### Restore drill

Follow `RESTORE_DRILL_CHECKLIST.md`. Summary:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -e TARGET_DATABASE_URL='postgresql://...' \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  restore --file <object-path> --yes

psql "$TARGET_DATABASE_URL" -X -f backup/test/drill-verify.sql
cd server
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma migrate status
```

### Migration status and apply

Read-only status:

```bash
cd server
DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma migrate status
```

Apply after approval and a verified backup:

```bash
cd server
DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma migrate deploy
```

Do not run `prisma migrate dev`, `prisma db push`, `prisma migrate reset`, or `--force` against production.

The repository runtime `Dockerfile` CMD runs `prisma migrate deploy` before starting Node. A normal Render application deploy can therefore apply this migration automatically. Treat that as a production migration: require a verified backup and approval before deploying, and confirm the migration line in the deploy log before the new instance serves traffic.

## Locally verified vs production-manual

### Locally verified

- PostgreSQL 18.7 client image and build guard.
- Source/target version checks.
- Backup, encryption, checksums, upload verification with local storage.
- Daily copy verification.
- Restore, guards, retention.
- PostgreSQL 17 and 18 E2E paths.
- PG18 archive refusal for a PG17 target.
- Redis lock success, skip, and release.
- Preflight tool/source/local-storage path.

### Production-manual

- Rotating the exposed Neon credential.
- Creating the R2 bucket, token, and lifecycle rules.
- Pushing the image to the registry.
- Creating the Render Cron Job, Redis binding, secrets, and age secret file.
- Running the first production backup.
- Verifying R2 write/read behavior in the real bucket.
- Running the production-like restore drill.
- Applying the Prisma migration.
- Deploying the application and smoke-testing.
- Configuring healthchecks and alert routing.

## Go/no-go

**No-go for production until:**

- [ ] The exposed Neon credential is rotated.
- [ ] R2 preflight and a real backup pass.
- [ ] Hourly and daily objects verify.
- [ ] The restore drill passes on a disposable target.
- [ ] The Render Cron Job runs successfully within its runtime limit.
- [ ] The migration is applied with a verified backup.
- [ ] Monitoring and alerts are active.
