# Deployment checks

Keep traffic paused until the checks below pass. No live rotation, migration, backup, or provider test is implied by the local test results.

## Before rollout

1. Rotate the exposed database credential at the provider. Update all web, worker, backup and migration connections through the secret manager. Revoke the old credential and verify it fails. Review repository history, logs and artifacts with redacted secret scanning.
2. Take a restorable snapshot. Restore the latest R2 backup into an isolated database, compare row counts and recent bills, then record recovery time and the latest recovered transaction.
3. Review Prisma migration status before approving deployment. Check both incremental sync and bill numbering. The startup scripts can run migrations. Use the approved migration process with a snapshot, then verify migration status again. Never point the concurrency suite at live data.
4. Set JWT_ACCESS_EXPIRY to 15m on existing services. Old access tokens retain their original expiry. Both frontends still use browser storage. Verify token refresh and sign-out in both apps.
5. Use one process and replica without Redis. For multiple replicas set REDIS_REQUIRED=true and configure REDIS_URL on each replica. Production cluster mode requires Redis. Required Redis outages return 503. Keep WHATSAPP_WORKER_INLINE=false across replicas and run one dedicated worker with npm run worker:whatsapp:prod -w server. Pause that worker independently during maintenance.
6. Set SYNC_RETENTION_DAYS before rollout. The default is 30 days. The web process prunes on startup and daily unless maintenance mode is active. Choose a window longer than expected offline use. Clients offline beyond retention may require a full data reload.
7. Set CAMERA_RELAY_ENABLED=false on hosts without relay assets. Live video requires a separately configured relay. Rotate old camera credentials and clear legacy database and relay state password fields after backup and owner approval. Configure VITE_HLS_URL and VITE_API_URL consistently at frontend build and server runtime. Apply equivalent CSP on separately hosted frontends.
8. Verify Meta endpoint registration, a signed test event, rejection of an invalid signature and replay of the same event without a second send. Keep provider secrets outside build artifacts.

## Rollout checks

- Require HTTP 200 from /api/health and /api/ready. Readiness checks the two required tables and required Redis connectivity.
- Check branch isolation, staff lens browsing, owner warehouse edits, concurrent checkout, cancellation, receipts, labels, warehouse asset loading and HLS playback. Test representative imports against the 2 MiB JSON and 64 KiB form limits.
- Alert on failed readiness, sustained 5xx spikes, slow queries, outbox backlog, failed workers, missing scheduled backups and sync lag. Monitor sync.prune.failed and missing sync.prune.completed for more than 26 hours. Confirm alert delivery before enabling traffic.
- Recheck dependency advisories on the deployment lockfile. Test major Prisma, MongoDB/Mongoose, router and Vite changes separately. Keep development servers private.
