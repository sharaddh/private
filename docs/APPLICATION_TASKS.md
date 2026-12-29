# KMJ application task sheet · 29 December 2026

The main app is optimized for desktop use and the warehouse for phones. Both were checked at 375 × 860 and 1440 × 860 in Chromium against an isolated PostgreSQL database. The audit used synthetic data. No live customer records, outbound messages, charges or production stock were used for testing.

## Database and server follow-up

The baseline was commit 7c3bfa1c. The local PostgreSQL fixture contained 20,000 customers, 20,000 bills, 20,000 orders and 35,000 stock rows across five active branches and the warehouse. Each service call ran once to warm up, then eight times. Timings are medians through JSON serialization without Redis, browser or network time. Statement counts can vary with related data such as prescriptions.

| Read | SQL statements before → after | Median before → after |
| --- | --- | --- |
| Warehouse dashboard | 47 → 2 | 75.8 → 15.1 ms |
| Retail dashboard | 20 → 11 | 59.4 → 34.5 ms |
| Customer suggestions | 2 → 1 | 40.2 → 27.1 ms |
| Customer report | 8 → 1 | 32.8 → 23.4 ms |
| Pending bills report | 7 → 1 | 16.2 → 9.2 ms |

- **Desktop** — The dashboard response fell from 121,429 to 58,432 JSON characters. Chromium at 1440 px showed ₹18,00,000 due on 18,000 bills, matching the pending report. The customer list and report showed 20,000 customers. Counts use all matching rows even when the preview is limited. Sales compare with the previous calendar month.
- **Phone** — At 375 px the warehouse showed 35,000 stock items and ₹8,46,00,000 in stock value. After adding a six-line test withdrawal, the dashboard showed four lines and the remaining count. Stock aggregation excludes inactive branches. A failed summary offers a retry.
- **Server** — Identical reads in progress can share work within their scope. Branch-specific changes clear affected route caches in one Redis scan. The warehouse summary is owner-only and combines all active branches. Report dates use IST boundaries even when PostgreSQL runs in another time zone.
- **Balance repair** — The owner action updates only changed customers in the selected branch. Active bill balances already reflect linked payments. Standalone payments are deducted once. No live balances were recalculated.
- **Checks** — 400 tests across tooling (3), server (312), retail (36), warehouse (2) and PostgreSQL (47). The date boundary was checked with database sessions in Asia/Kolkata and UTC. No schema migration.
- **HTTP load** — One synthetic owner, 25 concurrent reads, 200 each on the five routes above. All 1,000 returned the expected data in 2.009 seconds. Median 46 ms, p95 91 ms, maximum 134 ms. Local rate limit 2,000, database pool 20 connections. The repeated requests can share work. This run excludes real network latency, mixed writes and separate user sessions. Capacity for 1,000 simultaneous users remains open.

## Initial page audit results

| Check | Before | Tested build |
| --- | --- | --- |
| Retail login at 3.5 seconds | 53 scripts, 2,318,523 decoded bytes | 5 scripts, 306,655 bytes, down 87% |
| Retail dashboard at 3.5 seconds | 53 scripts, 2,318,523 decoded bytes | 12 scripts, 804,761 bytes, down 65% |
| Reports opening | 5 API requests | 1 request for the active tab |
| Warehouse signed out | Cart request returned 401 | No cart request |
| Screen checks | 67 flagged elements in 72 page opens, including repeats | 80 of 80 passed with populated cart and lens stock |
| Program tests | — | 3 migration tooling, 310 server, 36 retail, 2 warehouse and 43 PostgreSQL integration tests passed |
| Build checks | — | Production build, type checks, formatting and lint passed. Lint reports 95 retail and 28 warehouse warnings |

Decoded script bytes measure browser workload. Network speed, rendering and physical devices can change perceived load time. The warehouse startup bundle stayed about the same size. Its cart now uses the saved price and available quantity from the cart response, avoiding a second stock download.

**Local load check.** One process, one authenticated session, 25 concurrent requests, 1,000 reads split evenly across customers, ready orders, customer reports, pending reports and cart. All succeeded in 2.414 seconds. Median response was 60 ms, p95 was 92 ms and maximum was 135 ms. The local rate limit was raised to 2,000 for this run only. This excludes WAN latency, logins, write traffic and multi-user contention. Capacity for 1,000 simultaneous users remains unverified.

## Page checklist

Each row passed both viewport checks for visible content, browser exceptions, HTTP errors, document overflow and eight targeted axe rules. “Screen” covers opening the page. “Flow” adds a browser, API or database check for the action described. “Redirect” covers the landing screen. An open item is additional verification or improvement work.

| App | Route | Evidence | Completed | Open item |
| --- | --- | --- | --- | --- |
| Retail | /login | Flow | Owner API sign-in, lighter login, password button label | Expiry during a long shift |
| Retail | /staff-login | Screen | Staff form and password label, role checks in server tests | Full staff shift on a shared device |
| Retail | /owner-setup | Screen | Setup screen, owner bootstrap covered separately | Recovery process with a test owner |
| Retail | / | Flow | Dashboard with seeded data, on-demand scanner, manual SKU lookup | Physical camera scan |
| Retail | /customers | Flow | Registered a synthetic customer, paged directory, stale search protection and retry | Large imports and duplicate review |
| Retail | /customers/:id | Flow | Opened history with a visit, prescription, active bill and order. Linked lists follow pages | Long timelines on a slow connection |
| Retail | /customers/:id/create-visit | Flow | Opened form, tested visit date save, edit and deletion at service level | Keyboard-only form completion |
| Retail | /customers/:id/new-visit | Flow | Step labels and prescription problems save, edit and clear tests | Print layout on shop hardware |
| Retail | /workspace | Flow | Checkout, linked bill even without a visit, excessive advance rollback | Offline recovery during checkout |
| Retail | /orders | Flow | Ordered → In Lab → Ready → Delivered, partial quantities, stale stage rejection | Two live counters refreshing together |
| Retail | /bills | Flow | 120 date-matched bills, PDF download and duplicate checkout protection | Thermal printer margins |
| Retail | /collect | Flow | Matching active bill, balance checks and competing collections | Check terminal receipt reconciliation |
| Retail | /payments | Flow | Payment creation, edit, rollback, deletion and customer totals | Reconcile legacy balances with ledger |
| Retail | /pickup | Flow | Older bill found for exact order and customer. Unrelated bill untouched | Shared phone with multiple live family accounts |
| Retail | /delivery | Flow | One initial order request, split settlement and delivery rollback | Physical handover and notification receipt |
| Retail | /inventory | Flow | 25 stock items, branch isolation and last-unit contention | Large catalogue rendering |
| Retail | /inventory/scan/:code | Flow | Dashboard manual input opened the matching SKU and price | Camera permissions on shop devices |
| Retail | /inventory/withdraw | Flow | Created a test withdrawal. Insufficient stock rolls back | Scanner-assisted picking |
| Retail | /inventory/withdraw/history | Flow | Confirmed the saved SKU renders and is returned by API | Long history filtering |
| Retail | /inventory-v2 | Flow | Lot and movement isolation, single reversal, staff menu aligned with guard | Reconcile opening lots on staging |
| Retail | /reports | Flow | Four tabs, calendar ranges, full CSVs, active balances, inventory preview count | Large exports on a low-memory phone |
| Retail | /settings | Screen | Settings and status controls opened | Restore and external integration settings |
| Retail | /communications | Screen | WhatsApp screen, local queue and consent tests | Authorized Meta delivery, webhook receipt and billing handoff |
| Retail | /announcements | Redirect | Opens WhatsApp campaigns | Test campaign with authorized recipients |
| Retail | /cameras | Screen | Empty state and add entry | Authorized stream and reconnect |
| Retail | /visits | Redirect | Customer directory | — |
| Retail | /prescriptions | Redirect | Customer directory | — |
| Retail | * | Screen | Missing-route recovery screen | — |
| Warehouse | /login | Flow | Sign-in screen no longer fetches an anonymous cart | Shared phone sign-out and sign-in |
| Warehouse | / | Screen | Lens stock opened with a synthetic coating and mobile navigation | Large coating lists |
| Warehouse | /dashboard | Screen | Stats and shortcuts | Validate live shift totals |
| Warehouse | /demand | Screen | Demand list and new demand control | Supplier document and sharing |
| Warehouse | /update-stock | Screen | Coating actions and quantity controls named for assistive technology | All lens grids with gloves or small screen |
| Warehouse | /users | Screen | Owner summary and date controls | Reconcile multiple owner accounts |
| Warehouse | /users/new | Screen | Registration fields and password control | Provision and revoke a staging owner |
| Warehouse | /cart | Flow | Changed quantity on phone width, withdrew one pair, verified price, preserved failures | Connection loss while submitting |
| Warehouse | /withdrawals | Flow | Checked history and reversal, two users competing for one pair | Long-history editing on a phone |
| Warehouse | /fog-marks | Screen | List and first-mark action | Full create, rename and delete sequence |
| Warehouse | /lens-stock | Redirect | Stock home | — |
| Warehouse | * | Redirect | Stock home | — |

## Findings and follow-up

**Design review · 14/20 · Good.** The main navigation and action hierarchy pass the visual pattern review. Repeated cards and strong status colors can obscure the primary action on dense screens. This score is a technical review estimate, independent of pass counts.

| Dimension | Score out of 4 | Evidence and remaining work |
| --- | ---: | --- |
| Accessibility | 3 | Targeted control and ARIA checks passed. Contrast, keyboard focus and screen readers need a separate review |
| Performance | 3 | Startup and duplicate requests reduced. The camera player is still a large lazy chunk and scoped lists can grow |
| Responsive layout | 3 | Both widths passed document overflow checks. Verify internal tables, touch targets and virtual keyboards on devices |
| Theming | 2 | Shared theme tokens coexist with hard-coded status colors in Dashboard and Delivery |
| Visual consistency | 3 | Clear task navigation and status labels. Simplify dense counter panels |

| Priority | Status | Area and acceptance check |
| --- | --- | --- |
| P0 | Fixed | server/src/services/collection.ts and order.service.ts prevent an unrelated invoice from receiving payment. Missing bills and excessive collection roll back delivery |
| P0 | Fixed | server/src/services/cart.service.ts and warehouseTransaction.ts prevent two withdrawals spending one pair. Failed lines remain available |
| P1 | Fixed | client/src/services/pages.ts, Pickup and customer history use scoped pages and reject incomplete reads |
| P1 | Fixed | Reports counts all 1,100 customers, 120 active unpaid bills worth ₹12,000 and 25 low-stock items with 20 previewed. Both CSV row counts verified |
| P1 | Fixed | client/src/routes.ts and vite.config.ts keep unused pages, PDF tools and scanner code out of login |
| P1 | Fixed | Warehouse account cart isolation and build path. Explicit VITE_BASE still overrides the default |
| P1 | Open | Run sustained mixed reads and writes with separate staff accounts on production-sized staging. Record p95, error rate, pool wait and duplicate effects |
| P1 | Open | Confirm Meta acceptance and delivery to an authorized test number. Match its webhook to the message history. No sends in this audit |
| P2 | Fixed | Control labels, current navigation and hidden menu state across both clients |
| P2 | Open | Complete physical device, keyboard, contrast, camera and print checks from the table. Resolve hook warnings before broad component changes |
| P3 | Open | Consolidate status colors and reduce repeated high-emphasis panels |

Two P0 findings closed. Four of six P1 findings closed. One of two P2 findings closed. One P3 finding remains. Use /harden for failure paths, /optimize for large lists and /polish for the visual follow-up.

## How to repeat the checks

1. Work from a clean checkout with a disposable local PostgreSQL instance. Keep live credentials, Meta and background senders disconnected. Run the standard build, lint, typecheck, format:check and test:all npm scripts. Run the server test:integration script only against a separate disposable localhost database named kmj_tx_test. Its fixture removes test data.
2. For the browser sweep, serve both production builds from the local API at 127.0.0.1, with warehouse mounted at /warehouse/. Use a synthetic owner with a branch, customer ID sample-1, bill ID b-1, SKU TEST-1, a lens coating, cart line and withdrawal. The test assumes the default English UI. Install playwright-core and axe-core in a separate tools directory and supply a local Chromium executable.
3. Set AUDIT_PORT, AUDIT_TOOLS, AUDIT_CHROME, AUDIT_USERNAME and AUDIT_PASSWORD locally. Run `node scripts/audit-pages.mjs`. It only targets loopback and blocks external browser requests. It prints JSON lines with counts and route-level errors. Credentials and customer text are excluded. The exit code is nonzero on failed checks.
4. Inspect the eight axe rules in the script and test the open actions separately. Recheck release revision, readiness, retail and warehouse assets after publishing. The earlier [validation record](release-validation-2026-12-29.md) describes a different load test.

## Adding a feature

- Add the retail page once in client/src/routes.ts or register warehouse routes in warehouse/src/App.tsx. Choose the guard deliberately. Match the menu, server authorization and branch filters.
- Prefer server pages and aggregates for directories. Use readScopedRows only for filtered lists that need every row. Provide loading, empty, error and retry states. Use a stable secondary ordering key.
- Place dependent writes in one transaction. Test duplicate submits, two concurrent users, stale data, rollback and branch separation. Trigger external effects after commit.
- Add the path and representative data to scripts/audit-pages.mjs and a row to this checklist. Exercise both widths, light and dark themes, keyboard focus and the applicable staff role. Record a specific acceptance check for each new action.
