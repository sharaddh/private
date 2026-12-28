# KMJ ERP release validation, 29 December 2026

Hold the full rollout pending a production-sized staging test and a confirmed WhatsApp delivery. Prioritize the branch inventory fix for a controlled release. The deployed version was left running.

## Local results

All 330 workspace tests and 18 PostgreSQL integration tests passed. The database suite covered concurrent checkouts, cancellation, deletion, stock restoration and branch isolation. All eight migrations applied to a fresh PostgreSQL 17 database. Two workers claimed 100 distinct queue entries exactly once during the test. No external messages were sent during validation.

A cold backup was extracted into a separate directory and started locally. SHA-256 digests of the ordered user, branch, inventory and outbox records matched before and after recovery. This exercise did not use production backups.

## HTTP performance

One local API process, ten database connections, Redis disabled, 1,000 synthetic staff accounts, one branch and 5,000 stock items. Each round used 800 authenticated inventory page reads and 200 dashboard reads. The client and server ran on the same machine. The dashboard had no transaction history.

| Load | Successful responses | Round p95 in milliseconds |
|---|---:|---|
| Original simultaneous bursts | 3,000 of 3,000 | 4,708 / 3,770 / 3,691 |
| Updated simultaneous bursts | 3,000 of 3,000 | 4,275 / 1,962 / 1,864 |
| Updated at approximately 100 requests per second | 2,000 of 2,000 | 15 / 12 |

Burst timings include client queueing from round start. Paced timings start at each request. These short tests exclude browser rendering, WAN latency, login, concurrent writes and live traffic. Repeat with representative data and mixed read and write traffic before estimating sustained capacity.

## Live checks

The retail and warehouse entry pages returned HTTP 200. The readiness endpoint reported PostgreSQL and Redis connected. Meta returned CONNECTED, GREEN, code_verification_status EXPIRED and one approved template. Verify delivery and webhook receipt with an authorized test recipient before relying on automated messages.

Before rollout, check the managed backup restore path, run browser checkout and warehouse flows on staging, and confirm the deployment includes the branch inventory fix. Keep the previous build available for rollback.


## WhatsApp follow-up

The live account returned one approved English utility template for order confirmation. The enabled ORDER_CONFIRMED trigger points to that template. All eight migrations in the repository were present on the live database.

Six outbound records from November 10–12 lacked a provider message ID and contained explicit rejection codes. A single transaction corrected their status from submission_unknown to failed and updated the linked outbox classifications. The six outbox jobs remained failed. Verification matched all six records. No customer messages were replayed and no triggers were enabled.

| Recorded Meta code | Reason | Count |
|---|---|---:|
| 133010 | Account unregistered at submission | 3 |
| 131030 | Recipient outside the allowed list | 2 |
| 132001 | Template unavailable at submission | 1 |

Six later outbound records showed delivery or read receipts, including three from December 26. A new end-to-end delivery test is still outstanding. The code changes for future requests require deployment.
