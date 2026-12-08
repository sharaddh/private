# Restore Guide

This guide describes restoring an encrypted KMJ ERP backup into a clean PostgreSQL database. Restores are intentionally guarded and are never run automatically.

## Prerequisites

- Access to the backup bucket and the matching age identity file.
- The backup image, or a machine with `age`, `rclone`, and PostgreSQL 18.7 client tools.
- A new, empty target database. For Neon, create a new project or a new branch and use its direct (unpooled) connection string. The target server major must be greater than or equal to the backup source major.
- `psql` access to the target for version and post-restore checks.
- The target URL for the source database must not equal the configured source URL. The script refuses this.

## Before restoring

1. Identify the recovery point.
   - Hourly objects cover 7 days.
   - Daily objects cover 30 days.
   - Object run IDs are UTC. Directory dates use the scheduler's local timezone (`Asia/Kolkata` by default).
2. Verify the object before touching any database:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  verify --remote hourly/2026/12/08/kmj-erp_20261208T030421Z-1.dump.age
```

3. Use `--verify-only` to download, checksum, decrypt, and list the archive without restoring:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  restore --latest --verify-only
```

4. Confirm the target server major version:

```bash
psql "$TARGET_DATABASE_URL" -X -Atc "SELECT current_setting('server_version_num'), current_setting('server_version');"
```

A PG18 archive must not be restored into a PG17 target. The restore script enforces this from the archive header and target server version. `ALLOW_TARGET_OLDER_VERSION=1` is an explicit, discouraged override.

5. Run the read-only preflight for storage, source version, Redis, and identity:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  preflight restore
```

## Create an empty target

Neon:

- Create a new project or branch. Do not restore into the production branch.
- Use the direct connection string, not the pooled one.
- Keep the original database untouched until validation is complete.

Self-hosted PostgreSQL:

```bash
createdb -h TARGET_HOST -U TARGET_USER kmj_restored
```

The target must have no user tables. The restore refuses a non-empty target unless `--allow-nonempty` is passed. Even then it never drops tables.

## Restore

Newest hourly object:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -e TARGET_DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=require' \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  restore --latest --yes
```

Newest daily object:

```bash
... restore --latest-daily --yes
```

A specific object:

```bash
... restore --file daily/2026/12/01/kmj-erp_20261201T183000Z-1.dump.age --yes
```

Allow a non-empty target (advanced, still non-destructive):

```bash
... restore --file <object> --target-url <url> --yes --allow-nonempty
```

This flag does not drop existing tables or data. It only permits `pg_restore` to attempt the restore. Expect duplicate-object failures unless the target is genuinely compatible.

### What the restore script does

1. Resolves `--latest`, `--latest-daily`, or `--file`.
2. Requires `--yes` unless `--verify-only` is used.
3. Refuses a target whose URL normalizes to `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, or `BACKUP_DATABASE_URL`.
4. Downloads the object and its `.sha256` sidecar.
5. Verifies the checksum before decryption.
6. Decrypts with `age` using `AGE_IDENTITY_FILE`.
7. Validates the archive with `pg_restore --list`.
8. Reads the archive's source major version and the target `server_version_num`; refuses an incompatible target.
9. Checks the target for existing user tables.
10. Restores with `--no-owner --no-privileges --single-transaction --exit-on-error`. It never uses `--clean` or `--create`.
11. Runs post-checks for `_prisma_migrations`, table count, foreign-key count, and known table row counts.

## Post-restore validation

Run the generic drill validation SQL:

```bash
psql "$TARGET_DATABASE_URL" -X -f backup/test/drill-verify.sql
```

For the disposable E2E schema only, `backup/test/verify-restore.sql` contains schema-specific assertions. Do not use that file against production-shaped data.

The drill SQL reports:

- Applied, unfinished, and rolled-back migrations.
- User table, view, foreign-key, and sequence counts.
- Exact row counts for every user table.
- Sequence last values.
- Any unvalidated foreign keys (must be empty).

Then validate the application schema from the application checkout, using the target URL:

```bash
cd server
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma validate
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma migrate status
```

If the restored backup is older than the current code and migrations are pending, run:

```bash
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma migrate deploy
```

Only do this after confirming that the application version you will run matches the intended schema state.

Finally:

- Start the application against the target in a staging environment.
- Check login, dashboard, branch switching, billing, inventory, and reports.
- Compare key row counts with the incident report.
- Keep the original database intact until sign-off.

## Switching production to the restored database

1. Put the application into maintenance/read-only mode.
2. Take a final backup of the current database if it is still reachable.
3. Validate the restored database completely.
4. Update the production `DATABASE_URL` and `DATABASE_URL_UNPOOLED` secrets to the target.
5. Deploy or restart the application so it picks up the new secrets.
6. Run `prisma migrate status` against production.
7. Verify health checks and smoke-test critical flows.
8. Keep the old database available but isolated until the incident is closed.

Do not point the application at the restored database before validation is complete.

## Point-in-time choices

- Data loss around 10:00: restore the newest hourly object from before the incident.
- Data loss older than 7 days: use a daily object.
- Data loss older than 30 days: not covered by this policy. Escalate.
- Corruption discovered late: choose an object from before the first known good state, not simply the newest object.

## Partial recovery

The script restores a full database. For a single table or row-level recovery:

1. Restore the full backup into a disposable scratch database.
2. Export the needed rows or tables from the scratch database.
3. Import them into production with a reviewed, targeted script.

Never run a full restore or `--clean` against production to recover one table.

## Troubleshooting

### `age identity file not found`

- Confirm the key file is mounted at `AGE_IDENTITY_FILE`.
- On Windows Git Bash, export `MSYS_NO_PATHCONV=1` so `/keys/...` is not rewritten.
- Confirm container UID 70 can read the file. On Linux bind mounts:

```bash
sudo chown 70:70 backup/keys backup/keys/*
sudo chmod 600 backup/keys/*
```

### `checksum mismatch`

- Download again; the object may be incomplete.
- Do not decrypt or restore an object with a failing checksum.
- Check the bucket for a concurrent lifecycle deletion or incomplete multipart upload.

### `target has N tables`

The target is not empty. Create a fresh database or branch. Use `--allow-nonempty` only for deliberate advanced recovery, and expect non-destructive restore errors.

### `refusing to restore into the configured source/production database`

The target URL equals the configured source. Use a different target. Do not work around this guard by editing the environment in an ad-hoc way during an incident.

### `_prisma_migrations table is missing`

The object may not be a Prisma database, or the restore partially failed. Re-run into a fresh target. Use `--skip-postcheck` only for non-Prisma databases.

### `pg_restore: error: unsupported version` or `target PostgreSQL ... is older than archive source`

The backup image contains PostgreSQL 18.7 client tools. Use that image rather than an older local client. A PG18 archive must be restored into a PostgreSQL 18 or newer target. Restoring a PG18 archive into PG17 is blocked by default because the archive may contain PG18-only features. `ALLOW_TARGET_OLDER_VERSION=1` overrides the check but is not recommended for production.

If the archive source is PostgreSQL 17, a PostgreSQL 17 target is allowed even when `pg_restore` 18.7 is used.

### Restore takes too long or the connection drops

- Use a direct database URL, not a pooler.
- Increase the target's connection and compute limits temporarily.
- Run from a machine close to the target region.
- Keep `--single-transaction`; do not interrupt a restore midway.

### Lock or scheduler issues

Backups use a Redis lock and, unless `REQUIRE_REDIS_LOCK=1`, a local `flock` fallback. A stuck lock expires after `BACKUP_LOCK_TTL_MS` (2 hours by default). Restores are manual and do not use the backup lock.
