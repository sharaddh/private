# Backup Configuration Reference

All configuration is supplied through environment variables, normally via `backup/.env.backup` or the scheduler's secret store. Never commit this file.

## Required vs optional

**Required for every scheduled backup**

| Variable | Notes |
| --- | --- |
| `DATABASE_URL_UNPOOLED` | Direct Neon URL; no `-pooler` host |
| `STORAGE_BACKEND` | `s3` in production |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | When `STORAGE_S3_DEST` is not set |
| `AGE_RECIPIENTS` | At least one age public key; use primary plus escrow |

**Required for restore only**

| Variable | Notes |
| --- | --- |
| `AGE_IDENTITY_FILE` | Mounted identity file matching at least one recipient |

**Strongly recommended in production**

| Variable | Notes |
| --- | --- |
| `REDIS_URL` | Enables the distributed overlap lock |
| `REQUIRE_REDIS_LOCK=1` | Fail closed if Redis is unavailable |
| `REQUIRE_STATUS_UPLOAD=1` | Fail the run if status publication fails |
| `HEALTHCHECKS_PING_URL` | Dead-man's-switch monitoring |
| `BACKUP_LOCK_TTL_MS` | Keep above the longest expected run |

**Optional**

`BACKUP_DATABASE_URL`, `DATABASE_URL`, `PGCONNECT_TIMEOUT`, `FORCE_DAILY`, retention day counts, `POSTCHECK_TABLES`, `ALLOW_TARGET_OLDER_VERSION`, `STORAGE_LOCAL_DIR`, `STORAGE_S3_DEST`, `R2_ENDPOINT`, `RCLONE_REMOTE`, `NOTIFY_WEBHOOK_URL`, `WORK_DIR`, `TZ`, `BACKUP_LOCK_KEY`, `RUN_ID`.

## PostgreSQL version compatibility

The production image is pinned to PostgreSQL client tools **18.7**. The intended Neon database was verified read-only as PostgreSQL **18.7** (`server_version_num=180007`). `pg_dump` and `pg_restore` majors must be greater than or equal to the source server major. The restore script additionally refuses an archive whose source major is newer than the target server major unless `ALLOW_TARGET_OLDER_VERSION=1` is set.

`pg_dump` 18.7 can dump PostgreSQL 17 and 18 sources. For a PostgreSQL 17 source/target, the archive header records major 17 and a 17 target is allowed.

## Database source

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `DATABASE_URL_UNPOOLED` | Preferred | empty | Direct PostgreSQL URL used by `pg_dump` |
| `BACKUP_DATABASE_URL` | Optional | empty | Explicit override for the dump source |
| `DATABASE_URL` | Fallback | empty | Used only when no direct URL is configured |
| `PGCONNECT_TIMEOUT` | Optional | `30` | Connection timeout in seconds |

Resolution order: `BACKUP_DATABASE_URL`, then `DATABASE_URL_UNPOOLED`, then `DATABASE_URL`.

Use a direct connection, not a transaction pooler. The dump is a single long-running session. A pooler may terminate it or add unnecessary overhead.

## Storage

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `STORAGE_BACKEND` | Optional | `local` | `local` or `s3` |
| `STORAGE_LOCAL_DIR` | Local only | `/backups` | Root directory for the local backend |
| `STORAGE_S3_DEST` | Optional | `r2:$R2_BUCKET` | Full rclone destination, such as `r2:bucket/prefix` |
| `RCLONE_REMOTE` | Optional | `r2` | rclone remote name used to build the default destination |
| `R2_ACCOUNT_ID` | R2 | empty | Cloudflare account ID |
| `R2_BUCKET` | R2 | empty | Bucket name |
| `R2_ENDPOINT` | Optional | derived | `https://<account>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | R2 | empty | R2 token access key ID |
| `R2_SECRET_ACCESS_KEY` | R2 | empty | R2 token secret access key |

The container configures the rclone remote named in `STORAGE_S3_DEST` entirely through environment variables, using the Cloudflare S3 provider and `region=auto`. No rclone config file is written. For example, `r2:kmj-erp-backups` configures the remote named `r2`.

`R2_BUCKET` is validated as 3-63 lowercase letters, numbers, or hyphens, starting and ending with an alphanumeric character. `STORAGE_S3_DEST` must not contain whitespace. `R2_ENDPOINT` defaults to `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`; a non-HTTPS override logs a warning.

R2 operations use bounded retries with `--retries 3 --low-level-retries 10 --contimeout 30s --timeout 5m`. The daily copy is downloaded and checksum-verified, not only size-checked.

For another S3-compatible provider, set `STORAGE_BACKEND=s3`, `STORAGE_S3_DEST`, and the R2 endpoint/key variables. The same environment-based remote configuration is applied to the remote name you choose. Provider-specific options such as path-style addressing can be added with additional `RCLONE_CONFIG_<REMOTE>_*` variables.

## Encryption

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `AGE_RECIPIENTS` | Backup | empty | Comma-separated age public keys |
| `AGE_RECIPIENT` | Backup | empty | Single-recipient compatibility alias |
| `AGE_IDENTITY_FILE` | Restore/decrypt | empty | Path to an age identity file |

Every backup is encrypted to all configured recipients. Include at least:

- A primary operational key used by the restore operator.
- An offline escrow key stored separately.

`AGE_RECIPIENTS` is trimmed and empty entries are ignored. Invalid recipients cause the backup to fail before upload.

### Key rotation

To add a new key, append its public key to `AGE_RECIPIENTS`. New backups will be readable by the new key and by every existing key. Existing backups remain readable only by the keys that were configured when they were created. Keep old identities until the corresponding objects have expired (at least 30 days for daily objects).

There is no online re-encryption command in this toolchain. If a full re-encryption is required, download each object, decrypt with the old identity, re-encrypt with the new recipient set, and upload with a new checksum. Do this only during an approved maintenance window and verify every object afterward.

## Retention

| Variable | Default | Applies to |
| --- | --- | --- |
| `HOURLY_RETENTION_DAYS` | `7` | `hourly/` |
| `DAILY_RETENTION_DAYS` | `30` | `daily/` |
| `STATUS_RETENTION_DAYS` | `30` | `status/history/` |

Retention is enforced by the backup run and by `retention.sh`. For R2, also configure bucket lifecycle rules as described in `BACKUP_SETUP.md`.

Local retention deletes files older than the configured number of days. Remote retention uses `rclone delete --min-age` and removes empty directories. The current `status/latest.json` is never deleted by retention because it is outside `status/history/`.

## Locking

| Variable | Default | Description |
| --- | --- | --- |
| `REDIS_URL` | empty | Redis URL used for the distributed lock |
| `REQUIRE_REDIS_LOCK` | `0` | `1` fails the run instead of falling back to `flock` |
| `BACKUP_LOCK_KEY` | `kmj:backup:lock` | Lock key |
| `BACKUP_LOCK_TTL_MS` | `7200000` | Lock expiry, 2 hours |

The lock is acquired with `SET key value NX PX ttl`. The value is the run ID, and release uses a compare-and-delete Lua script so a stale run cannot delete another run's lock.

In production set `REQUIRE_REDIS_LOCK=1`. If Redis is not configured, unreachable, or `redis-cli` is unavailable, the run fails closed. With the default `0`, the script falls back to `flock` on `$STATE_DIR/backup.lock`; this is intended for local/manual use, not a multi-instance scheduler. If the lock is already held, the run exits successfully with status `skipped` and does not overwrite `status/latest.json`.

Redis authentication is passed through `REDISCLI_AUTH`, not the process argument list. `rediss://` enables TLS. ACL usernames other than `default` are supported.

## Notifications

| Variable | Required | Description |
| --- | --- | --- |
| `HEALTHCHECKS_PING_URL` | Optional | Dead-man's-switch ping base URL |
| `NOTIFY_WEBHOOK_URL` | Optional | Generic incoming webhook URL |

Healthchecks calls:

- `${HEALTHCHECKS_PING_URL}/start` after the lock is acquired.
- `${HEALTHCHECKS_PING_URL}` on success.
- `${HEALTHCHECKS_PING_URL}/fail` on failure.

The webhook payload is JSON with both `text` and `content` keys. Failures do not block the backup result.

## Runtime controls

| Variable | Default | Description |
| --- | --- | --- |
| `TZ` | `UTC` in the image | Process timezone for logs; object paths and the daily copy are always UTC |
| `FORCE_DAILY` | `0` | `1` forces a daily copy regardless of the UTC hour |
| `REQUIRE_STATUS_UPLOAD` | `1` | When `1`, a verified backup is marked failed if status publication fails |
| `ALLOW_TARGET_OLDER_VERSION` | `0` | Permit restoring an archive into an older PostgreSQL major |
| `POSTCHECK_TABLES` | `customers orders bills invoices` | Optional tables checked after restore |
| `RUN_ID` | timestamp + PID | Override for testing only |
| `WORK_DIR` | `/work` | Writable root inside the container |
| `STATE_DIR` | `$WORK_DIR/state` | Lock and local status files |
| `TMP_DIR` | `$WORK_DIR/tmp` | Temporary plaintext dumps; cleared on exit |

A run is considered daily when the UTC hour is `00` or `FORCE_DAILY=1`. The daily object is a copy of the same encrypted hourly archive, uploaded under `daily/`.

## Object layout

```text
hourly/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age
hourly/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age.sha256
daily/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age
daily/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age.sha256
status/latest.json
status/history/20261208T030421Z-1.json
```

The run ID is a UTC timestamp plus the process ID. The date directory and the daily-copy decision are computed in UTC, matching the `30 0,6,12,18 * * *` UTC schedule. `TZ` does not change them.

## Status document

`status/latest.json` is overwritten only by successful or failed backup runs. Skipped overlapping runs write history only.

Example:

```json
{
  "runId": "20261208T030421Z-1",
  "status": "success",
  "message": "",
  "file": "hourly/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age",
  "dailyFile": "daily/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age",
  "sha256": "966e1ea0d2d7ffbad27ce3b4b15c4fc0dafef13ae898dc37728c0d1666727986",
  "timestamp": "2026-12-08T03:04:22Z",
  "storageBackend": "s3",
  "stage": "done",
  "sourceServerVersion": "18.7 (3190d2f)",
  "sourceServerVersionNum": "180007",
  "pgDumpVersion": "18.7",
  "sizeBytes": 45586,
  "durationSeconds": 58
}
```

`stage` identifies the failure point: `config`, `lock`, `version-check`, `dump`, `validate`, `encrypt`, `checksum`, `upload`, `verify-upload`, `retention`, or `done`.

When `REQUIRE_STATUS_UPLOAD=1` (the default), a successfully verified backup whose `status/latest.json` upload fails is recorded and returned as `failed` with `message` explaining that status publication failed. This prevents a silent green result when monitoring state cannot be persisted. A `status/history` upload failure is logged as a warning but does not change the backup result.

## Exit behavior

- `backup`: `0` on success or skipped lock; nonzero on failure.
- `preflight`: `0` when configuration and connectivity checks pass; nonzero otherwise.
- `restore`: `0` on success or verify-only; nonzero on any guard or restore error.
- `retention`: `0` normally; nonzero on configuration errors.
- `verify`: `0` when checks pass; nonzero otherwise.

The `on_exit` handler always attempts to write a status document and release the lock, including on failure.

## Sizing and cost notes

The suggested policy keeps 28 hourly objects (7 days at 4 per day) and 30 daily objects. At roughly 20 MB per encrypted archive, total storage is about 1.3 to 1.5 GB.

List-price estimates checked in December 2026:

- Cloudflare R2: `$0.015/GB-month`, 10 GB free, no egress fee.
- Backblaze B2: `$6.95/TB-month`, 10 GB free, egress free up to 3x stored.
- AWS S3 Standard: `$0.023/GB-month`, 100 GB/month egress free.
- Wasabi: `$7.99/TB-month` with a 1 TB minimum and 90-day minimum retention, which is a poor fit here.

At the expected size, R2 and B2 are effectively free at list price. Server-side storage is not the main cost; scheduler execution time and operator effort dominate.
