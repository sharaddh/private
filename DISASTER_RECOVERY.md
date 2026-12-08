# Disaster Recovery Plan

## Objectives

| Objective | Target |
| --- | --- |
| Recovery point objective (RPO) | 6 hours nominal, 24 hours worst case |
| Recovery time objective (RTO) | To be measured during drills; initial target under 2 hours |
| Backup retention | 7 days hourly, 30 days daily |
| Encryption | age public-key encryption with primary and escrow keys |
| Backup independence | Separate Cloudflare R2 account/bucket from the database provider |
| PostgreSQL compatibility | Backup image and intended Neon source are PostgreSQL 18.7; 17 sources are also supported by the 18.7 client |

RPO assumes the scheduler runs every 6 hours and the last successful backup is available. If backups have been failing, the effective RPO is the age of the newest verified object. Monitor `status/latest.json` and the healthcheck.

The RTO target is provisional until a full drill is completed with production-sized data.

## Roles

- Incident commander: declares the incident, approves recovery, owns communication.
- Database operator: performs the restore, validates data, manages the target database.
- Application operator: updates secrets, deploys/restarts the application, runs smoke tests.
- Security lead: handles credential or key compromise.
- Scribe: records timeline, decisions, and evidence.

Fill in named contacts and escalation paths before go-live.

## Incident decision tree

1. Is production data lost, corrupted, or inaccessible?
   - No: continue normal incident handling; do not restore.
   - Yes: declare a disaster recovery incident.
2. Is the primary database provider reachable?
   - Yes: preserve the current database for forensics, then restore to a new database/branch.
   - No: restore to an alternate PostgreSQL provider/new account using the encrypted R2 objects.
3. Is the age identity available?
   - Yes: proceed.
   - No: use the escrow identity. If both are unavailable, backups are unrecoverable.
4. Is R2 reachable?
   - Yes: proceed with the newest verified object before the incident.
   - No: check for a secondary copy or provider status. Do not assume the newest local state is safe.
5. Has the backup job been failing?
   - Check `status/latest.json`, healthcheck history, and object timestamps. Choose the newest object that passes checksum verification.

## Standard recovery runbook

### 1. Declare and stabilize

- Declare the incident and assign roles.
- Put the application into maintenance or read-only mode to prevent further writes.
- Do not delete the current database, volumes, or snapshots.
- Record the incident start time and the last known good transaction time.

### 2. Choose the recovery point

- List recent objects:

```bash
rclone lsf r2:kmj-erp-backups/hourly --files-only -R | sort | tail -n 20
rclone lsf r2:kmj-erp-backups/daily --files-only -R | sort | tail -n 10
```

- Choose the newest object created before the first known bad state.
- Verify it before use:

```bash
docker run --rm --env-file backup/.env.backup \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  verify --remote <object-path>
```

### 3. Prepare the target

Preferred:

- Create a new Neon project or branch.
- Use its direct/unpooled connection string.
- Do not reuse the production branch as the restore target.

Acceptable:

- Create an empty database on alternate infrastructure.
- Ensure the PostgreSQL major version is compatible with the archive source. The restore script checks this automatically; a PG18 archive is refused for a PG17 target.
- Ensure there is enough storage for the restored size plus indexes.

Never restore directly over the current production database.

### 4. Restore

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -e AGE_IDENTITY_FILE=/keys/kmj-backup-primary.key \
  -e TARGET_DATABASE_URL='postgresql://...' \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  registry.example.com/kmj-erp-backup:18.7 \
  restore --file <object-path> --yes
```

Record the selected object, checksum, start time, and finish time.

### 5. Validate

- Confirm `_prisma_migrations` is present and its count matches the expected migration state.
- Compare table counts, foreign-key count, sequence values, and critical business totals.
- Run `prisma migrate status` against the target.
- Start the application against the target in staging mode.
- Exercise login, branch switching, dashboard, billing, inventory, reports, and any recently changed flows.
- Have a business owner confirm sample records.

### 6. Cut over

- Take a final backup of the current database if it is still reachable.
- Update production `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
- Deploy or restart the application.
- Confirm health checks and background workers.
- Re-enable writes.
- Monitor errors, latency, and database connections.

### 7. Close out

- Keep the old database isolated for the agreed retention period.
- Rotate any credentials exposed during the incident.
- Document the timeline, recovery point, data loss, and validation evidence.
- Schedule a post-incident review and update this plan.

## Scenario playbooks

### Accidental deletion or bad migration

1. Stop writes.
2. Identify the first bad transaction or deployment time.
3. Restore to a new branch/project from the newest object before that time.
4. Validate the schema with `prisma migrate status`.
5. Compare affected tables with business owners.
6. Cut over only after sign-off.

If a migration caused the issue, deploying a corrective migration may be faster than a restore. Prefer the least destructive option that preserves data integrity.

### Database provider outage

1. Confirm the outage from the provider status page and direct connection attempts.
2. Do not delete the existing project.
3. Create a new project/branch on the same or an alternate provider.
4. Restore the latest verified object from R2.
5. Update application secrets to the new direct URL.
6. Validate and cut over.

### Region or provider loss

- R2 is independent of the database provider and should remain reachable.
- If the primary region is unavailable, create the target in another region or provider.
- Measure restore time; large databases may exceed the provisional RTO.
- Keep database egress and restore throughput in mind.

### R2 unavailable

- Existing backups cannot be downloaded until R2 recovers.
- The application database may still be healthy; continue operating while monitoring.
- Do not disable backups permanently. Fix credentials or provider access and run a manual backup.
- If R2 is unavailable during a database disaster, the newest recoverable point may be older than expected. Escalate immediately.

### Age identity lost

- Attempt recovery from the escrow key.
- If both identities are lost, encrypted backups cannot be decrypted. There is no recovery path.
- After restoring access with the escrow key, generate a new primary key, add it to `AGE_RECIPIENTS`, run a new backup, and verify decryption with the new key.

### Credential compromise

- Suspect R2 keys: revoke the token, create a scoped replacement, update the secret store, and run a manual backup. Existing objects remain encrypted.
- Suspect database credentials: rotate the database password and update the application and backup secrets.
- Suspect age identity: assume backups may be decryptable by the attacker. Generate a new key pair, update recipients, and retain old keys only as long as necessary for retention.
- Review provider audit logs for object downloads or database access.

### Backup job failures

1. Check the healthcheck history and `status/latest.json`.
2. Inspect scheduler logs for `stage`.
3. Common causes:
   - Expired database password.
   - R2 token revoked or bucket policy changed.
   - Disk or memory limits in the scheduler.
    - Redis lock unavailable when `REQUIRE_REDIS_LOCK=1`, or a stale local lock when using the fallback.
   - Age recipient misconfiguration.
4. Run the backup manually with the same image and environment.
5. Confirm a new object and checksum, then re-enable the schedule.

A skipped run due to an overlap is not a failure, but repeated skips may indicate a scheduler or lock problem. A failed run updates `status/latest.json` and pings `/fail`.

### Ransomware or destructive attack

1. Isolate affected systems and preserve evidence.
2. Do not restore onto a potentially compromised network.
3. Restore to an isolated environment from an object created before the intrusion.
4. Validate integrity and check for malicious changes.
5. Rotate all credentials and keys.
6. Involve the security lead and legal/compliance as required.

## Recovery drills

Run at least quarterly, and after any major schema or infrastructure change.

Drill checklist:

- [ ] Select a recent object without looking at the current database.
- [ ] Verify the checksum and decrypt with `restore --verify-only`.
- [ ] Restore into a disposable target using the 18.7 image.
- [ ] Run `backup/test/drill-verify.sql` and `prisma migrate status`.
- [ ] Start the application against the target.
- [ ] Record restore duration, data size, and any errors.
- [ ] Confirm the escrow key works in a separate exercise.
- [ ] Update the RTO estimate and this plan.

Use `RESTORE_DRILL_CHECKLIST.md` for the complete production-like procedure. Do not count a backup as valid until a restore drill has succeeded.

## Monitoring and early warning

- Healthchecks.io or equivalent dead-man's switch every 6 hours.
- Alert on `status/latest.json` status `failed`.
- Alert when the newest object is older than 7 hours.
- Alert on repeated skipped runs.
- Alert on bucket lifecycle or access-policy changes.
- Review backup sizes for unexpected drops, which can indicate a partial or empty dump.

## Assumptions and limitations

- This plan covers logical PostgreSQL backups, not the entire hosting account.
- Object storage, scheduler configuration, and DNS are separate recovery dependencies.
- The backup container is not a high-availability solution. It provides recovery points.
- Backups are encrypted but not immutable unless the bucket also enables object lock or versioning.
- The restore script restores a full database; partial recovery is a manual, reviewed procedure.
- Production integration, scheduler creation, and Cloudflare resource creation remain pending explicit approval.
