# Cloudflare R2 Setup Guide

This guide prepares the R2 bucket used by the KMJ ERP backup job. It does **not** create buckets, tokens, or lifecycle rules automatically. Perform these steps manually after approval.

## 1. Create the bucket

In the Cloudflare dashboard:

1. Open **R2 Object Storage**.
2. Select **Create bucket**.
3. Name it, for example `kmj-erp-backups`.
4. Choose the automatic location or a region close to the Render service.
5. Keep the bucket **private**. Do not enable public access or a public custom domain.

The backup image validates `R2_BUCKET` as 3-63 lowercase letters, numbers, or hyphens, starting and ending with an alphanumeric character.

## 2. Create a scoped API token

1. Open **R2 Object Storage > Manage R2 API Tokens**.
2. Select **Create API Token**.
3. Name it, for example `kmj-erp-backup`.
4. Permissions: **Object Read & Write**.
5. Scope it to the single backup bucket, not all buckets.
6. Set an expiry appropriate to your rotation policy.
7. Save the **Access Key ID** and **Secret Access Key** immediately. The secret is shown once.

The account ID is shown in the R2 overview and in the token details. The endpoint is:

```text
https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com
```

Do not grant account-level administrative permissions to this token.

## 3. Configure the backup environment

Add these values to the scheduler's secret store or `backup/.env.backup`:

```dotenv
STORAGE_BACKEND=s3
R2_ACCOUNT_ID=<account-id>
R2_BUCKET=kmj-erp-backups
R2_ACCESS_KEY_ID=<access-key-id>
R2_SECRET_ACCESS_KEY=<secret-access-key>
```

Optional overrides:

```dotenv
# R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
# STORAGE_S3_DEST=r2:kmj-erp-backups
# RCLONE_REMOTE=r2
```

The container builds the rclone remote from the prefix of `STORAGE_S3_DEST` (default `r2`). No rclone config file is written. The generated remote uses:

```text
type = s3
provider = Cloudflare
endpoint = https://<account-id>.r2.cloudflarestorage.com
region = auto
```

## 4. Configure lifecycle rules

In the bucket settings, add object lifecycle rules:

| Prefix | Action |
| --- | --- |
| `hourly/` | Delete objects after 7 days |
| `daily/` | Delete objects after 30 days |
| `status/history/` | Delete objects after 30 days |
| All prefixes | Abort incomplete multipart uploads after 1 day |

Do **not** create a rule for `status/latest.json` or for the entire `status/` prefix. `status/latest.json` must remain available for monitoring.

The backup script also applies retention on every run. Lifecycle rules are defense in depth and protect against a scheduler outage.

## 5. Verify connectivity without uploading data

Run the read-only preflight. It lists the bucket root, which validates the endpoint, bucket name, and token read/list permission. It does not create or delete objects.

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  preflight backup
```

Expected: `storage check: R2 bucket/path reachable` followed by `preflight OK mode=backup`.

A read-only preflight cannot prove write permission. The first manual backup is the write test; its upload verification is mandatory.

## 6. Run the first manual backup

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v "$PWD/backup/keys:/keys:ro" \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  backup
```

The run must end with exit code `0` and upload:

```text
hourly/YYYY/MM/DD/kmj-erp_<run>.dump.age
hourly/YYYY/MM/DD/kmj-erp_<run>.dump.age.sha256
daily/YYYY/MM/DD/kmj-erp_<run>.dump.age        (when the run is daily)
daily/YYYY/MM/DD/kmj-erp_<run>.dump.age.sha256
status/latest.json
status/history/<run>.json
```

Inspect `status/latest.json` and confirm:

- `"status": "success"`
- `"file"` and `"dailyFile"` point to the expected objects
- `"sourceServerVersionNum": "180007"`
- `"pgDumpVersion": "18.7"`
- `"sizeBytes"` is non-zero

## 7. Verify the uploaded object

Verify the hourly object and the daily copy independently:

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  verify --remote hourly/YYYY/MM/DD/kmj-erp_<run>.dump.age
```

```bash
docker run --rm \
  --env-file backup/.env.backup \
  -v kmj-backup-work:/work \
  ghcr.io/<org>/kmj-erp-backup:18.7 \
  verify --remote daily/YYYY/MM/DD/kmj-erp_<run>.dump.age
```

`verify --remote` downloads the object and its sidecar, checks the checksum, and prints the size and SHA-256.

## 8. Upload and download verification behavior

The backup pipeline does not report success until all of these pass:

1. The dump archive is non-empty and readable by `pg_restore --list`.
2. The encrypted object has a SHA-256 sidecar.
3. The hourly object is uploaded.
4. The hourly object is downloaded again from R2.
5. The downloaded object's sidecar checksum and expected SHA-256 both match.
6. The remote object size matches the local encrypted size.
7. If the run is daily, the same download, checksum, and size checks pass for the daily copy.
8. Retention completes.
9. `status/latest.json` is published. With `REQUIRE_STATUS_UPLOAD=1`, a `status/latest.json` publication failure turns the run into a failure. A `status/history` failure is logged as a warning.

Any failure exits non-zero, records `status/latest.json` as `failed`, and pings the healthcheck `/fail` endpoint. There is no success status when upload verification fails.

## 9. Failure handling when R2 is unavailable

| Failure | Behavior |
| --- | --- |
| DNS, endpoint, or network failure | `rclone` retries, then the run fails with a non-zero exit code |
| Invalid access key or secret | The run fails before any backup success is reported |
| Bucket missing | The run fails |
| Token lacks list/read/write permission | Preflight or the upload fails |
| Upload succeeds but download verification fails | The run fails and reports `verify-upload` |
| Daily copy upload or verification fails | The run fails |
| Retention fails | A warning is logged; the backup object may still be valid; lifecycle rules are the backstop |
| Status upload fails | With `REQUIRE_STATUS_UPLOAD=1`, the run is marked failed |

R2 outages do not corrupt existing objects. Keep the scheduler enabled and fix credentials or connectivity; the next successful run resumes the schedule.

## 10. Token rotation

1. Create a replacement token scoped to the same bucket.
2. Update `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY` in the secret store.
3. Run `preflight backup` and one manual backup.
4. Verify the new object.
5. Revoke the old token.

Existing objects remain encrypted with age; rotating R2 credentials does not affect decryption.

## 11. Security notes

- Keep the bucket private.
- Use a bucket-scoped token, not an account-wide token.
- Never commit `.env.backup` or print the secret access key.
- Client-side age encryption is mandatory; R2 server-side encryption is optional defense in depth.
- Enable provider audit logging if available and review object downloads during incidents.
