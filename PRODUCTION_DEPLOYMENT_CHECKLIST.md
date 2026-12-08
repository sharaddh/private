# Production Deployment Checklist

Use this checklist in order. Do not mark an item complete based on intent; attach the command output or evidence. No production resource should be created until the corresponding step is explicitly approved.

## 0. Security precondition

- [ ] Rotate the Neon database role password if any connection string was exposed in terminal output, logs, or chat during the audit. Update `DATABASE_URL_UNPOOLED`, `DATABASE_URL`, and the application secrets. Do not continue production setup with a credential that has been displayed.
- [ ] Confirm `.env.backup`, key files, dumps, and checksums are not tracked by git.

```bash
git status --short
git check-ignore -v backup/.env.backup backup/keys/ backup/work/
```

## 1. Compatibility gate

- [ ] Confirm the intended Neon server version. The audited value was `180007` / PostgreSQL `18.7`. Re-check before final deployment if the Neon project changed.

```bash
psql "$DATABASE_URL_UNPOOLED" -X -Atc "SELECT current_setting('server_version_num'), current_setting('server_version');"
```

- [ ] Confirm the image tools are PostgreSQL 18.7.

```bash
docker run --rm ghcr.io/<org>/kmj-erp-backup:18.7 pg_dump --version
docker run --rm ghcr.io/<org>/kmj-erp-backup:18.7 pg_restore --version
```

- [ ] Local E2E passed for PostgreSQL 18.7.
- [ ] Local E2E passed for PostgreSQL 17 source/target with the 18.7 client.
- [ ] Version guard test passed: a PG18 archive was refused for a PG17 target.

## 2. Age keys

- [ ] Generate primary and escrow identities on an offline trusted machine.
- [ ] Store the two identity files in separate secure locations.
- [ ] Record only the public keys for `AGE_RECIPIENTS`.
- [ ] Confirm both public keys can decrypt a test file in a local exercise.
- [ ] Do not store the identity in git, the image, chat, or a normal Render environment variable.

## 3. R2 bucket and token

Follow `R2_SETUP_GUIDE.md`.

- [ ] Create a private `kmj-erp-backups` bucket.
- [ ] Create a bucket-scoped **Object Read & Write** token.
- [ ] Save the access key ID and secret in the secret store.
- [ ] Add lifecycle rules: `hourly/` 7 days, `daily/` 30 days, `status/history/` 30 days, abort multipart after 1 day.
- [ ] Do not lifecycle-delete `status/latest.json`.
- [ ] Do not enable public access.

## 4. Backup configuration

- [ ] Copy `backup/.env.backup.example` to a secret store or local ignored file.
- [ ] Set `DATABASE_URL_UNPOOLED` to the direct Neon URL.
- [ ] Set `STORAGE_BACKEND=s3`.
- [ ] Set `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
- [ ] Set `AGE_RECIPIENTS` to the primary and escrow public keys.
- [ ] Set `AGE_IDENTITY_FILE` only where restores/decrypts are run.
- [ ] Set `REDIS_URL` and `REQUIRE_REDIS_LOCK=1`.
- [ ] Set `REQUIRE_STATUS_UPLOAD=1`.
- [ ] Set `TZ=UTC`.
- [ ] Set retention values `7`, `30`, `30`.
- [ ] Set `HEALTHCHECKS_PING_URL` and optional `NOTIFY_WEBHOOK_URL`.
- [ ] Leave `DATABASE_URL` empty in the backup job unless there is a deliberate reason to use it as a fallback.
- [ ] Confirm no secret is present in a tracked file.

## 5. Image build and preflight

- [ ] Build with the `backup` directory as context.

```bash
docker build -t ghcr.io/<org>/kmj-erp-backup:18.7 backup
docker run --rm ghcr.io/<org>/kmj-erp-backup:18.7 pg_dump --version
```

- [ ] Push the image.

```bash
docker push ghcr.io/<org>/kmj-erp-backup:18.7
```

- [ ] Run read-only preflight with the production configuration.

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  preflight backup
```

- [ ] Result is `preflight OK mode=backup`.
- [ ] If preflight fails, stop. Do not create the Cron Job.

## 6. First manual backup

- [ ] Run one manual backup outside the scheduler or via a manual Render trigger.

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  backup
```

- [ ] Exit code is `0`.
- [ ] `status/latest.json` shows `"status":"success"`.
- [ ] `sourceServerVersionNum` is `180007`.
- [ ] `pgDumpVersion` is `18.7`.
- [ ] Hourly object, daily object, and both checksum sidecars exist.
- [ ] `verify --remote` passes for the hourly object.
- [ ] `verify --remote` passes for the daily object.
- [ ] Healthcheck received success.
- [ ] Record the run duration and object sizes.

## 7. Restore drill

Follow `RESTORE_DRILL_CHECKLIST.md`.

- [ ] Drill target is a new empty database or new empty database inside a disposable Neon branch, never production.
- [ ] Checksum verification passes.
- [ ] Decryption passes.
- [ ] Restore completes.
- [ ] `drill-verify.sql` output is captured.
- [ ] `prisma migrate status` reports the expected state.
- [ ] Table counts, foreign keys, sequences, and application smoke tests pass.
- [ ] Restore duration and data size are recorded.
- [ ] Drill target is cleaned up only after evidence is captured.
- [ ] Do not count the backup as production-ready until this drill passes.

## 8. Render Cron Job

Follow `RENDER_CRON_SETUP.md`. Do not modify existing Render services.

- [ ] Create a new Cron Job named `kmj-erp-backup`.
- [ ] Use image `ghcr.io/<org>/kmj-erp-backup:18.7`.
- [ ] Command: `backup`.
- [ ] Schedule: `30 0,6,12,18 * * *` in UTC.
- [ ] Region matches the database region.
- [ ] Add all required environment variables and the age secret file.
- [ ] Set `REQUIRE_REDIS_LOCK=1`.
- [ ] Set `REQUIRE_STATUS_UPLOAD=1`.
- [ ] Trigger a manual run; exit code `0` and status success.
- [ ] Confirm the run completed within the Render Cron Job runtime limit.
- [ ] Leave the schedule enabled only after the restore drill and first-run checks pass.

## 9. Prisma migration `20261205000000_incremental_sync`

The audited production database did **not** have this migration recorded and `public.sync_changes` was absent. The migration is additive and creates one table and one index.

Preconditions:

- [ ] A verified backup exists.
- [ ] The restore drill passed.
- [ ] `prisma migrate status` against the target shows no drift and only this pending migration.
- [ ] The application build matches the migration commit.
- [ ] An approved maintenance window is active.
- [ ] `DATABASE_URL` is set to the direct/unpooled URL for the CLI.

Read-only status check:

```bash
cd server
DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma migrate status
```

Apply only after approval:

```bash
cd server
DATABASE_URL="$DATABASE_URL_UNPOOLED" npx prisma migrate deploy
```

- [ ] `migrate deploy` reports success.
- [ ] `sync_changes` exists with the expected columns and index.
- [ ] `prisma migrate status` reports the database is up to date.
- [ ] The application deploy starts only after the migration succeeds.

Do not use `prisma migrate dev`, `prisma db push`, `prisma migrate reset`, or `--force`.

The repository runtime `Dockerfile` CMD also runs `prisma migrate deploy` before starting Node. A normal Render application deploy can therefore apply this pending migration automatically. Treat that as a production migration: require a verified backup, a passing restore drill, and approval before deploying. Watch the deploy logs for the migration and confirm it succeeded before the new application instance serves traffic.

Rollback note: the migration is additive. If the application must be rolled back, leave the table in place and deploy the previous application version. Dropping the table is a separate destructive change requiring explicit approval and a fresh verified backup.

## 10. Application deployment order

- [ ] Backup job is running and verified.
- [ ] Migration applied successfully.
- [ ] Application image built from the matching commit.
- [ ] Render deploy uses `DATABASE_URL_UNPOOLED` for migration where supported.
- [ ] Health check `/api/health` passes.
- [ ] Login, branch switching, dashboard, billing, inventory, and reports smoke-tested.
- [ ] Sync endpoint `/api/sync` responds correctly.
- [ ] Background WhatsApp worker starts normally.

## 11. Monitoring and go-live

- [ ] Healthchecks.io period 6 hours, grace 1 hour.
- [ ] Alert on `status/latest.json` `"status":"failed"`.
- [ ] Alert when the newest hourly object is older than 7 hours.
- [ ] Alert on repeated skipped runs.
- [ ] Alert on R2 credential or lifecycle changes.
- [ ] Alert on backup duration approaching the Render runtime limit.
- [ ] Record the first successful scheduled run time.

## 12. Rollback / pause

- [ ] To pause backups, suspend the Cron Job; do not delete R2 objects.
- [ ] If the new application deploy fails, restore the previous application version. Keep the additive `sync_changes` table.
- [ ] If a backup fails repeatedly, stop the schedule, run a manual backup with logs, and verify R2 and Redis before re-enabling.
- [ ] Never test restore guards by pointing at production.

## Final sign-off

- [ ] PostgreSQL compatibility verified.
- [ ] R2 upload, download, checksum, and retention verified.
- [ ] Restore drill passed on a disposable target.
- [ ] Migration applied with a verified backup.
- [ ] Cron Job ran successfully on schedule.
- [ ] Monitoring and alerts active.
- [ ] Named owners for database, application, security, and incident response.
