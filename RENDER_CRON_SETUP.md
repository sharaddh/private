# Render Cron Job Setup

This document prepares the backup image for Render Cron Jobs. It does **not** create or modify any Render service, secret, Redis instance, or Cron Job. Those actions require explicit approval.

## 1. Deployment model

Render Cron Jobs are one-shot executions. The backup image is designed for this model:

- The container starts, runs one backup, writes status to R2, releases the lock, and exits.
- `/work` is ephemeral. No persistent disk is required.
- Logs go to stderr and Render's log stream. Database URLs are masked.
- Exit code `0` means success or a deliberate overlapping-run skip. Non-zero means failure and Render marks the run failed.

## 2. Build and publish the image

The Docker build context must be the `backup` directory, not the repository root. The Dockerfile copies only files in that context and excludes `.env`, keys, dumps, and the test directory.

```bash
docker build -t ghcr.io/<org>/kmj-erp-backup:18.7 backup
docker push ghcr.io/<org>/kmj-erp-backup:18.7
```

If the registry is private, configure Render with registry credentials. Keep the image tag immutable (`18.7`) and publish a new tag for changes.

Expected image properties:

- Base: `postgres:18.7-alpine`.
- `pg_dump`, `pg_restore`, and `psql` all report `18.7`.
- Entrypoint: `/opt/backup/docker-entrypoint.sh`.
- Default command: `backup`.
- Runs as the non-root `postgres` user.
- Contains `age`, `rclone`, `jq`, `curl`, `redis-cli`, `flock`, and `tzdata`.

## 3. Create the Cron Job in Render

Do not change existing services. Create a **new** Cron Job.

Dashboard fields:

| Field | Value |
| --- | --- |
| Type | Cron Job |
| Name | `kmj-erp-backup` |
| Region | Same region as the database, ideally `Ohio (us-east-2)` for the current Neon region |
| Schedule | `30 0,6,12,18 * * *` |
| Timezone | UTC (Render schedules are UTC) |
| Image | `ghcr.io/<org>/kmj-erp-backup:18.7` |
| Command | `backup` |
| Instance type | Smallest instance that completes the dump within the runtime limit; measure the first run |
| Persistent disk | None |

The schedule runs at 00:30, 06:30, 12:30, and 18:30 UTC. The 00:30 UTC run is hour `00` in UTC, so it creates the daily copy. The daily-copy decision and object paths are computed in UTC; changing `TZ` does not shift them.

## 4. Environment variables

Add these as Render environment variables/secrets on the Cron Job:

### Required

| Variable | Value |
| --- | --- |
| `DATABASE_URL_UNPOOLED` | Direct Neon connection string, secret. Do not use a `-pooler` host. |
| `STORAGE_BACKEND` | `s3` |
| `R2_ACCOUNT_ID` | Cloudflare account ID |
| `R2_BUCKET` | `kmj-erp-backups` |
| `R2_ACCESS_KEY_ID` | R2 token access key, secret |
| `R2_SECRET_ACCESS_KEY` | R2 token secret, secret |
| `AGE_RECIPIENTS` | Comma-separated primary and escrow age public keys |
| `AGE_IDENTITY_FILE` | `/etc/secrets/kmj-backup-primary.key` |
| `REDIS_URL` | Render Redis internal URL, secret |
| `REQUIRE_REDIS_LOCK` | `1` |
| `REQUIRE_STATUS_UPLOAD` | `1` |

### Recommended

| Variable | Value |
| --- | --- |
| `TZ` | `UTC` |
| `PGCONNECT_TIMEOUT` | `30` |
| `HOURLY_RETENTION_DAYS` | `7` |
| `DAILY_RETENTION_DAYS` | `30` |
| `STATUS_RETENTION_DAYS` | `30` |
| `HEALTHCHECKS_PING_URL` | Healthchecks.io ping base URL |
| `NOTIFY_WEBHOOK_URL` | Optional Slack/Discord/generic webhook |

Do not set `DATABASE_URL` to the pooled URL in this job. If it is set, it is a fallback source and a restore guard target.

### Age identity secret file

Add a Render **Secret File**:

- Name: `kmj-backup-primary.key`
- Mount path: `/etc/secrets/kmj-backup-primary.key`
- Contents: the primary age identity file.

The backup run only needs `AGE_RECIPIENTS`. The identity file is needed if the same job image is used for a restore or decrypt operation. If Render does not offer secret files for Cron Jobs in your plan, do not paste the identity into a normal environment variable; run restores outside Render instead.

## 5. Redis and locking

Use the existing Render Redis instance or a dedicated one in the same region.

- `REDIS_URL` may be `redis://` or `rediss://`; `rediss://` enables TLS.
- `REQUIRE_REDIS_LOCK=1` makes the job fail closed if Redis is unreachable. This avoids relying on `flock`, which is not shared between ephemeral Cron Job containers.
- The lock key is `kmj:backup:lock`, TTL 2 hours. Release is compare-and-delete.
- If a run is already active, the second run exits `0` with status `skipped` and does not overwrite `status/latest.json`.

## 6. R2 connectivity

Before creating the Cron Job, complete `R2_SETUP_GUIDE.md` and run the read-only preflight from a machine with the same environment:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  preflight backup
```

Expected: `preflight OK mode=backup`.

A successful preflight proves source DB access, PostgreSQL version compatibility, R2 list access, Redis connectivity when configured, and age recipient syntax. The first real run proves R2 write permission and upload verification.

## 7. Exit codes and logging

| Exit code | Meaning |
| --- | --- |
| `0` | Backup verified successfully, or an overlapping run was skipped |
| non-zero | Configuration, version, dump, encryption, upload, verification, retention/status, or lock failure |

Render marks a non-zero run as failed. The script logs:

- Run ID and masked source URL.
- PostgreSQL client and source versions.
- Lock mode.
- Each stage: `version-check`, `dump`, `validate`, `encrypt`, `checksum`, `upload`, `verify-upload`, `retention`, `done`.
- SHA-256, size, and object paths.
- A failure stage and message.

Logs must never contain the database password, R2 secret, Redis password, or age identity. Do not add debug commands that print environment variables.

## 8. First run and acceptance

1. Create the Cron Job without a schedule change to existing services.
2. Trigger one manual run.
3. Confirm the run exits `0`.
4. Confirm `status/latest.json` shows `"status":"success"`, `"sourceServerVersionNum":"180007"`, and a non-zero `sizeBytes`.
5. Verify the hourly and daily objects with `verify --remote`.
6. Record the run duration and compare it with Render's runtime limit.
7. Confirm the healthcheck received `/start` and success pings.
8. Run a restore drill using the newest object before enabling the schedule for production.
9. Only then leave the `30 0,6,12,18 * * *` schedule enabled.

## 9. Illustrative Blueprint

Use the dashboard fields above as the source of truth. The following is illustrative and must be checked against the current Render Blueprint schema before use:

```yaml
services:
  - type: cron
    name: kmj-erp-backup
    runtime: image
    region: ohio
    schedule: "30 0,6,12,18 * * *"
    image:
      url: ghcr.io/<org>/kmj-erp-backup:18.7
    command: backup
    envVars:
      - key: STORAGE_BACKEND
        value: s3
      - key: R2_BUCKET
        value: kmj-erp-backups
      - key: R2_ACCOUNT_ID
        sync: false
      - key: R2_ACCESS_KEY_ID
        sync: false
      - key: R2_SECRET_ACCESS_KEY
        sync: false
      - key: DATABASE_URL_UNPOOLED
        sync: false
      - key: AGE_RECIPIENTS
        sync: false
      - key: AGE_IDENTITY_FILE
        value: /etc/secrets/kmj-backup-primary.key
      - key: REDIS_URL
        sync: false
      - key: REQUIRE_REDIS_LOCK
        value: "1"
      - key: REQUIRE_STATUS_UPLOAD
        value: "1"
      - key: TZ
        value: UTC
```

Do not commit this Blueprint with real secret values. Render `sync: false` variables must be entered in the dashboard.

## 10. Rollback

If the Cron Job must be disabled:

1. Suspend the Cron Job in Render; do not delete existing application services.
2. Keep the R2 bucket and objects.
3. Investigate using `status/latest.json`, Render logs, and the healthcheck history.
4. Run a manual backup after the fix.
5. Re-enable the schedule only after the manual run and verification pass.
