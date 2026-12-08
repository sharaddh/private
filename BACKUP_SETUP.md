# KMJ ERP Database Backup Setup

This directory contains a self-contained PostgreSQL backup and restore toolchain. It is designed to run as a one-shot Docker container from a scheduler such as a Render Cron Job, a VPS cron entry, or a manual operator command.

No production database was modified and no production scheduler or Cloudflare resource was created as part of this scaffold. A read-only version query was used to confirm the intended Neon server version.

## PostgreSQL version compatibility

The production destination is Neon PostgreSQL **18.7** (`server_version_num=180007`, verified read-only). The backup image is therefore pinned to `postgres:18.7-alpine`, which provides `pg_dump`, `pg_restore`, and `psql` 18.7.

At runtime the scripts also enforce compatibility:

- Before dumping, the source `server_version_num` is read with `psql`. The run fails if the image's client major is older than the source major.
- The dump tool versions are recorded in `status/latest.json`.
- Before restoring, the archive's `Dumped from database version` header is compared with the target server and the `pg_restore` client. A PG18 archive is refused for a PG17 target unless `ALLOW_TARGET_OLDER_VERSION=1` is set explicitly.
- The image build fails if `pg_dump` and `pg_restore` versions differ or are not major version 18.

## Architecture

Each run performs:

1. Version check against the direct/unpooled source.
2. `pg_dump` against the direct/unpooled PostgreSQL URL using the custom archive format.
3. Validation of the archive with `pg_restore --list`.
4. Encryption with `age` using one or more public keys.
5. SHA-256 checksum generation.
6. Upload to local storage or Cloudflare R2 through `rclone`.
7. Re-download and checksum/size verification of the uploaded hourly object and the daily copy.
8. Retention cleanup and status publication.
9. Optional healthcheck and webhook notifications.

The container is based on `postgres:18.7-alpine`. It runs as the unprivileged `postgres` user and contains `pg_dump`, `pg_restore`, `psql`, `age`, `rclone`, `jq`, `redis-cli`, and `flock`.

## Files

| File | Purpose |
| --- | --- |
| `backup/Dockerfile` | Backup image definition |
| `backup/docker-entrypoint.sh` | Dispatches `backup`, `restore`, `retention`, `encrypt`, `decrypt`, `verify`, `preflight`, `keygen`, `shell` |
| `backup/lib.sh` | Shared storage, encryption, checksum, PostgreSQL version checks, lock, status, and notification helpers |
| `backup/backup.sh` | Backup pipeline |
| `backup/restore.sh` | Guarded restore pipeline |
| `backup/preflight.sh` | Read-only production preflight: tools, source version, storage, Redis, age configuration |
| `backup/retention.sh` | Retention-only entry point |
| `backup/verify.sh` | Local or remote object verification |
| `backup/encrypt.sh`, `backup/decrypt.sh` | Standalone crypto helpers |
| `backup/docker-compose.backup.yml` | Local/VPS compose wrapper |
| `backup/docker-compose.test.yml` | Disposable end-to-end test stack |
| `backup/test/e2e.sh` | End-to-end backup/restore/guard test |
| `backup/test/seed.sql` | Deterministic Prisma-like test schema and data |
| `backup/test/verify-restore.sql` | E2E-specific post-restore validation queries |
| `backup/test/drill-verify.sql` | Generic read-only validation queries for a production drill |
| `backup/.env.backup.example` | Environment template (no secrets) |

## Local end-to-end test

Prerequisite: Docker Desktop or another Docker Engine with Compose v2.

From the `backup` directory:

```bash
bash test/e2e.sh
```

Windows (Git Bash):

```bash
cd /path/to/repo/backup
bash test/e2e.sh
```

The script:

- Starts disposable `source-db` and `target-db` PostgreSQL 18.7 containers by default.
- Seeds 500 customers, 2,000 orders, 1,000 bills, 100 invoices, JSONB, arrays, Unicode, a view, indexes, foreign keys, and `_prisma_migrations`.
- Generates a disposable age identity inside a named volume.
- Runs `preflight`, the backup, verifies the hourly and daily objects, and restores the newest object.
- Compares row counts, table count, foreign-key count, sequence state, view rows, and Unicode content.
- Confirms the PG version check and records `sourceServerVersionNum` in status.
- Confirms that restoring into a non-empty target is refused without `--allow-nonempty`.
- Confirms that restoring into the configured source/production URL is refused.
- Confirms that an overlapping run is skipped and that the Redis lock is released.
- Runs retention as a smoke test.
- Removes all test volumes.

Expected result: `E2E PASS`.

The same test can be run against PostgreSQL 17 source/target databases to prove that the 18.7 client can dump and restore an older server:

```bash
PG_IMAGE=postgres:17-alpine bash test/e2e.sh
```

## First production setup (after approval)

### 1. Generate and escrow age keys

Generate the primary and escrow key pairs on a trusted offline machine, not on the database host:

```bash
age-keygen -o kmj-backup-primary.key
age-keygen -o kmj-backup-escrow.key
```

Each command prints a public key. Keep the two identity files in separate secure locations. Only the public keys are placed in the backup environment:

```dotenv
AGE_RECIPIENTS=age1primary...,age1escrow...
```

The container's `keygen` command exists for local testing only. Do not generate production keys inside an ephemeral container and discard the volume.

### 2. Create the R2 bucket

- Create a private bucket, for example `kmj-erp-backups`.
- Create an R2 API token scoped to that bucket with object read/write/delete permissions.
- Add lifecycle rules:
  - `hourly/` prefix: delete after 7 days.
  - `daily/` prefix: delete after 30 days.
  - `status/history/` prefix: delete after 30 days. Do not add a lifecycle rule for `status/latest.json`.
  - Abort incomplete multipart uploads after 1 day.
- The script also enforces retention; lifecycle rules are defense in depth.

### 3. Configure the environment

Copy the example and fill it in:

```bash
cp backup/.env.backup.example backup/.env.backup
```

Required for R2:

```dotenv
DATABASE_URL_UNPOOLED=postgresql://...
STORAGE_BACKEND=s3
R2_ACCOUNT_ID=...
R2_BUCKET=kmj-erp-backups
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
AGE_RECIPIENTS=age1primary...,age1escrow...
AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key
HOURLY_RETENTION_DAYS=7
DAILY_RETENTION_DAYS=30
STATUS_RETENTION_DAYS=30
HEALTHCHECKS_PING_URL=https://hc-ping.com/...
REDIS_URL=rediss://default:...@...:6379
REQUIRE_REDIS_LOCK=1
```

`DATABASE_URL_UNPOOLED` is preferred so the dump uses a direct connection rather than a pooler. `BACKUP_DATABASE_URL` can be used to override it explicitly. Do not set `DATABASE_URL` to the pooled URL in the backup job unless you intentionally want it used as the fallback source.

The complete variable reference is in `BACKUP_CONFIGURATION.md`. R2-specific setup is in `R2_SETUP_GUIDE.md`.

Never commit `.env.backup`, identity files, or downloaded archives. They are covered by `.gitignore` and `.dockerignore`.

### 3a. Run preflight before scheduling

`preflight` is read-only against R2 and validates the source version, storage access, Redis, and age configuration. It does not upload a backup.

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  preflight backup
```

Expected: `preflight OK mode=backup`. A failure here must be fixed before the first scheduled run.

### 4. Build and publish the image

```bash
docker build -t registry.example.com/kmj-erp-backup:18.7 backup
docker push registry.example.com/kmj-erp-backup:18.7
```

Run it once manually with the temporary local storage backend first if desired:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 backup
```

For a local bind-mounted `keys` directory, ensure the key files are readable by container UID 70 (`postgres`). On Linux:

```bash
sudo chown 70:70 backup/keys backup/keys/*
```

### 5. Schedule the job

Render Cron Jobs run in UTC. The production schedule is:

```text
30 0,6,12,18 * * *
```

That fires at 00:30, 06:30, 12:30, and 18:30 UTC. The 00:30 UTC run is hour `00` in UTC, sets the daily flag, and writes both the hourly object and a copy under `daily/`. The daily-copy decision and object paths are computed in UTC, so a misconfigured `TZ` cannot silently suppress the daily copy.

### Render Cron Job settings

See `RENDER_CRON_SETUP.md` for the full dashboard/Blueprint configuration. Summary:

- Image: the published 18.7 backup image.
- Command: `backup` (the image entrypoint defaults to this).
- Schedule: `30 0,6,12,18 * * *` (UTC).
- Instance type: the smallest that reliably completes the dump within the job timeout.
- Environment variables:
  - `DATABASE_URL_UNPOOLED` as a secret.
  - `STORAGE_BACKEND=s3`.
  - `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`.
  - `AGE_RECIPIENTS`.
  - `AGE_IDENTITY_FILE=/etc/secrets/kmj-backup-primary.key` when using a Render secret file.
  - `REDIS_URL` from the application Redis instance.
  - `REQUIRE_REDIS_LOCK=1`.
  - `REQUIRE_STATUS_UPLOAD=1`.
  - `HEALTHCHECKS_PING_URL` and optional `NOTIFY_WEBHOOK_URL`.
- Secret file: add a Render secret file named `kmj-backup-primary.key` containing the primary age identity. Render mounts it read-only under `/etc/secrets/`.
- Do not configure a persistent disk. `/work` is ephemeral and is cleaned on exit.

Render Cron Jobs have a maximum runtime. Verify that the first real backup completes comfortably within it, and raise the instance size if the database grows.

### 6. Alerts

Create a healthchecks.io check with a period of 6 hours and a grace period of 1 hour. Set `HEALTHCHECKS_PING_URL` to its ping URL. The backup script pings `/start`, the base URL on success, and `/fail` on failure.

`NOTIFY_WEBHOOK_URL` is optional. The payload contains both `text` and `content` fields so it works with Slack-style and Discord-style incoming webhooks.

Alert on:

- Healthcheck failure.
- `status/latest.json` showing `"status":"failed"`.
- Missing R2 objects for more than one expected period.
- Backup duration approaching the scheduler timeout.

### 7. Verify a real backup

```bash
docker run --rm --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 verify --remote hourly/YYYY/MM/DD/kmj-erp_....dump.age
```

Then perform the restore drill in `RESTORE_GUIDE.md` and record it in `RESTORE_DRILL_CHECKLIST.md`. Do not consider the backup production-ready until a restore drill has passed.

## Windows notes

- Run the end-to-end test from Git Bash with `bash test/e2e.sh`.
- Git Bash path conversion can rewrite container paths such as `/keys/key.txt`. The test script exports `MSYS_NO_PATHCONV=1`. Apply the same setting when running manual Docker commands from Git Bash.
- Prefer `--env-file` over many `-e` arguments to avoid quoting problems.
- Docker Desktop must be running before the test starts.

## Safety properties

- Backups are encrypted before they leave the container.
- Each object has a SHA-256 sidecar and is verified after upload; the daily copy is downloaded and checksum-verified too.
- The run fails if the backup object or its daily copy cannot be verified, or if status publication fails while `REQUIRE_STATUS_UPLOAD=1`.
- PostgreSQL client/source/target versions are checked before dump and restore.
- Restores require an explicit target URL and `--yes`.
- The restore script refuses to target the configured source/production URL.
- Non-empty targets are refused unless `--allow-nonempty` is passed; tables are never dropped.
- Restores run with `--single-transaction --exit-on-error` and without `--clean`.
- A Redis lock prevents overlapping scheduled runs. In production set `REQUIRE_REDIS_LOCK=1` so a Redis outage fails closed instead of relying on a per-container `flock`.
- Temporary plaintext dumps are deleted on exit.
- Database credentials are masked in logs.
