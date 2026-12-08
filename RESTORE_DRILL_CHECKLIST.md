# Restore Drill Checklist

Purpose: prove that an encrypted production backup can be restored into a clean, production-like PostgreSQL database and that the restored schema and data are usable. This is a drill, not a production recovery.

**Never restore into the production database, production branch, or any database that the application currently uses.** The restore script also refuses the configured source URL.

## 1. Preconditions

- [ ] A recent backup object exists in R2 and has a `.sha256` sidecar.
- [ ] The backup job's `status/latest.json` shows success.
- [ ] The primary age identity is available; the escrow identity is available for a separate exercise.
- [ ] The target is PostgreSQL 18 or newer. The audited production source is PostgreSQL 18.7.
- [ ] The target database is empty. A Neon branch that contains production data is not an empty target; create a new empty database inside the branch or use a new project/instance.
- [ ] The drill is approved and the target is clearly labeled as disposable.
- [ ] The production application is not pointed at the drill target.

## 2. Select the recovery point

List recent objects (use a locally configured rclone remote or the Cloudflare dashboard; do not paste the R2 secret into shell history):

```bash
rclone lsf r2:kmj-erp-backups/hourly --files-only -R | sort | tail -n 20
rclone lsf r2:kmj-erp-backups/daily --files-only -R | sort | tail -n 10
```

- [ ] Record the selected object path.
- [ ] Record the object timestamp and the reason for selecting it.
- [ ] Do not simply select the newest object if the drill is testing a known bad state.

## 3. Verify without restoring

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  restore --file <object-path> --verify-only
```

Expected:

- [ ] Download succeeds.
- [ ] SHA-256 sidecar verifies.
- [ ] Decryption succeeds.
- [ ] `pg_restore --list` reads the archive.
- [ ] Log reports the archive source major (expected `18` for current production).

If any check fails, stop and select another object or investigate storage/encryption first.

## 4. Prepare an empty target

### Option A: disposable Docker PostgreSQL 18.7

```bash
docker run -d --name kmj-restore-drill \
  -e POSTGRES_PASSWORD='<drill-password>' \
  -e POSTGRES_DB=kmj_restore_drill \
  -p 55432:5432 \
  postgres:18.7-alpine
```

Target URL:

```text
postgresql://postgres:<drill-password>@127.0.0.1:55432/kmj_restore_drill
```

### Option B: new empty database in a Neon branch

Create a disposable Neon branch or use a new Neon project. Connect with its admin/direct URL and create an empty database:

```bash
psql "$NEON_BRANCH_ADMIN_URL" -X -v ON_ERROR_STOP=1 -c 'CREATE DATABASE kmj_restore_drill;'
```

Target URL: the branch's direct host with database `kmj_restore_drill`.

Do not use the production database name or production branch as the target.

### Confirm empty

```bash
psql "$TARGET_DATABASE_URL" -X -Atc \
  "SELECT count(*) FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog','information_schema');"
```

- [ ] Result is `0`.

## 5. Confirm version compatibility

```bash
psql "$TARGET_DATABASE_URL" -X -Atc \
  "SELECT current_setting('server_version_num'), current_setting('server_version');"
```

- [ ] Target major is greater than or equal to the archive source major.
- [ ] A PG18 archive is not restored into a PG17 target.
- [ ] Do not set `ALLOW_TARGET_OLDER_VERSION=1` for a production drill.

## 6. Restore

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -e TARGET_DATABASE_URL='postgresql://...' \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  restore --file <object-path> --yes
```

Expected log sequence:

- [ ] Selected backup object.
- [ ] Checksum verified.
- [ ] Archive decrypted and readable.
- [ ] `restore version check` shows compatible archive, `pg_restore`, and target versions.
- [ ] Existing table count is `0`.
- [ ] Restore runs with `--single-transaction --exit-on-error` and no `--clean`.
- [ ] Post-check reports `_prisma_migrations`, tables, foreign keys, and configured table counts.
- [ ] `restore completed successfully`.

Do not pass `--allow-nonempty` for the drill.

## 7. Validate schema and data

Run the generic drill SQL:

```bash
psql "$TARGET_DATABASE_URL" -X -f backup/test/drill-verify.sql | tee backup/restore-drill-verify.txt
```

- [ ] `_prisma_migrations` count is greater than zero.
- [ ] No unfinished or rolled-back migrations.
- [ ] Table count is plausible for the current schema.
- [ ] Foreign-key count is plausible.
- [ ] No unvalidated foreign keys.
- [ ] Exact counts for critical tables match the source snapshot or the incident expectation.
- [ ] Sequence values are present and not behind the maximum IDs.
- [ ] Views resolve and return rows where expected.

Check the migration state from the application checkout:

```bash
cd server
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma validate
DATABASE_URL="$TARGET_DATABASE_URL" npx prisma migrate status
```

- [ ] `prisma validate` passes.
- [ ] `migrate status` reports the database is up to date, or the expected pending migration is documented.
- [ ] Do not run `migrate deploy` against production as part of the drill.

Optional application smoke test against the drill target:

- [ ] Start the server with `DATABASE_URL` and `DATABASE_URL_UNPOOLED` set to the drill target in an isolated environment.
- [ ] Log in.
- [ ] Switch branches.
- [ ] Open dashboard, billing, inventory, and reports.
- [ ] Confirm `/api/health`.
- [ ] Confirm `/api/sync` responds.

## 8. Compare with source evidence

- [ ] Record source table counts from the last known good period or a read-only source query.
- [ ] Record restored table counts.
- [ ] Investigate any unexpected difference, especially empty large tables.
- [ ] Confirm Unicode/JSON/array fields in a sample record.
- [ ] Confirm a known customer, order, bill, and invoice by ID.

## 9. Record results

| Item | Result |
| --- | --- |
| Object path | |
| Object timestamp | |
| Archive source major | |
| Target server version | |
| Checksum | |
| Download time | |
| Decrypt time | |
| Restore time | |
| Database size | |
| Table count | |
| Foreign-key count | |
| `_prisma_migrations` count | |
| `prisma migrate status` | |
| Application smoke test | |
| Operator | |
| Date | |

- [ ] Attach `backup/restore-drill-verify.txt`.
- [ ] Attach the restore log (with secrets masked).
- [ ] Record any deviations and follow-up actions.

## 10. Cleanup

- [ ] Capture evidence first.
- [ ] Stop and remove the disposable container, or delete the disposable Neon branch/database.
- [ ] Do not delete the production database, branch, or R2 objects.
- [ ] Confirm the production application was never pointed at the drill target.

```bash
docker rm -f kmj-restore-drill
```

## 11. Drill acceptance

The drill passes only if:

- [ ] Checksum verification passed before decryption.
- [ ] Decryption used the expected identity.
- [ ] Restore completed without errors.
- [ ] Prisma migration state is valid.
- [ ] Critical table counts and relationships are valid.
- [ ] Application smoke tests passed (if performed).
- [ ] The target was empty and disposable.
- [ ] Production was never used as the restore target.

If any item fails, do not mark the backup system production-ready. Fix the issue, take a new verified backup if needed, and repeat the drill.
