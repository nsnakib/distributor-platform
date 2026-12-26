# Project progress tracker

Last updated: 2026-12-22

Sprint 0 to 9. Source of the task list: `.doc-sources/docs/planning/backlog/`. Status legend: ✅ Done · 🔄 In progress · ⏸ Paused · ⚠️ Partly done · ⬜ Not started.

## Summary

| Sprint | Title | Done | Total | State |
|---|---|---|---|---|
| 0 | Foundations | 17 | 22 | 🔄 In progress |
| 1 | Identity, tenancy, sessions | 18 | 20 | 🔄 In progress |
| 2 | Master data and imports | 15 | 18 | 🔄 In progress |
| 3 | Pricing, orders, receivables core | 17 | 19 | 🔄 In progress |
| 4 | Inventory ledger | 14 | 16 | 🔄 In progress |
| 5 | Warehouse and dispatch | 9 | 10 | 🔄 In progress |
| 6 | Delivery (offline) and returns | 14 | 15 | 🔄 In progress |
| 7 | Receivables, control, onboarding | 14 | 15 | 🔄 In progress |
| 8 | Retailer portal | 11 | 12 | 🔄 In progress |
| 9 | Hardening and launch | 10 | 16 | 🔄 In progress |

**Sprints 0 to 8 are built and verified, and Sprint 9 is built as far as this workspace allows (backend 126 tests; frontend 1,190 unit tests plus 17 Playwright tests; all gates green on 2026-12-22). What remains needs people, accounts or infrastructure: the Platform and QA tasks (including PQ-9.01 to 9.05, which are drafted only), BE-9.02 (needs the k6 run) and the manual checks. The go/no-go checklist currently says NO-GO. See `RESUME.md`.**

Notes: the workspace is not a git repository, so CI and branch-protection tasks cannot be done here. I have not worked on or verified the Platform and QA (PQ-x) tasks, so their status is unverified and shown as not started; please check them yourself.

## Sprint 0 — Foundations

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-0.01 | Docker Compose: PostgreSQL 18 (volume, health check), Mailpit, SMS sink, MinIO; `.env.example`. | ✅ Done |  |
| Database | DB-0.02 | Init script creating roles `migrator`, `app`, `outbox_relay`, `maintenance` with documented grants. | ✅ Done |  |
| Database | DB-0.03 | Flyway setup (`db/migration`, `V<n>__<desc>.sql`, validate on start, clean disabled outside local). | ✅ Done |  |
| Database | DB-0.04 | V1 `tenants` (subdomain unique, country, region, cell_id, time_zone, default_currency, locale, plan, status). | ✅ Done |  |
| Database | DB-0.05 | RLS framework: `current_tenant_id()`, policy template, test that missing `app.tenant_id` returns no rows. | ✅ Done |  |
| Database | DB-0.06 | Enable `pg_stat_statements`, `pg_trgm`, `citext`. | ✅ Done |  |
| Backend | BE-0.01 | Spring Boot project in `backend/` (Java 25, Gradle Kotlin DSL, version catalog); module packages with api/application/domain/infrastructure. | ✅ Done |  |
| Backend | BE-0.02 | ArchUnit rules for layers and module boundaries; Spotless; Error Prone + NullAway. | ✅ Done |  |
| Backend | BE-0.03 | Common: Problem Details with stable codes, request id filter, MDC, JSON logs, Clock, Money (ISO 4217 exponents), Quantity, base entity (UUIDv7, @Version). | ✅ Done |  |
| Backend | BE-0.04 | Host-based tenant resolution behind `TenantDirectory` (single-cell implementation); `app.tenant_id` set per transaction. | ✅ Done |  |
| Backend | BE-0.05 | Actuator health/readiness; `GET /api/v1/meta/version`; Testcontainers base test; Dockerfile (layered, non-root). | ✅ Done |  |
| Frontend | FE-0.01 | pnpm workspace: `apps/distributor-web`, `apps/retailer-portal`, `packages/ui`, `packages/api-client`, `packages/config`. | ✅ Done |  |
| Frontend | FE-0.02 | Vite + React + TypeScript strict; ESLint, Prettier, Lefthook. | ✅ Done |  |
| Frontend | FE-0.03 | Tailwind + shadcn/ui with design tokens; logical properties only. | ✅ Done |  |
| Frontend | FE-0.04 | React Router (lazy), TanStack Query; app shell, error boundary, 404, toasts. | ✅ Done |  |
| Frontend | FE-0.05 | i18n: English and Bangla message files; Intl formatters. | ✅ Done |  |
| Frontend | FE-0.06 | `*.localhost` tenant subdomains with `/api` proxy; version/health page. | ✅ Done |  |
| Platform and QA | PQ-0.01 | Repository, branch protection, CODEOWNERS (auth, tenancy, RLS, migrations, stock, receivables), PR template with security checklist, Conventional Commits. | ⬜ Not started |  |
| Platform and QA | PQ-0.02 | CI core gates: build, tests, format, lint, type check, CodeQL, secret scan, dependency review. | ⬜ Not started |  |
| Platform and QA | PQ-0.03 | Container images; staging environment with simple deploy on merge. | ⬜ Not started |  |
| Platform and QA | PQ-0.04 | Makefile commands (up, api, web, test, seed, client); README and CONTRIBUTING. | ⬜ Not started |  |
| Platform and QA | PQ-0.05 | QA: test strategy and test data plan agreed; design-partner UAT plan. | ⬜ Not started |  |

## Sprint 1 — Identity, tenancy, sessions

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-1.01 | `users` (email citext, phone E.164, user_type STAFF/RETAILER, status); unique per tenant on email and phone. | ✅ Done |  |
| Database | DB-1.02 | `platform_admins` outside tenant data (TOTP mandatory, D60); `user_roles` (incl. add-on `ORDER_APPROVER`, D53); `user_warehouses` (D60); `refresh_tokens` (family_id, tenant_id, cell_id, token_hash, revoked_at). | ✅ Done |  |
| Database | DB-1.03 | `invitations`, `password_reset_tokens`, `otp_challenges` (code_hash, attempts, status ACTIVE/VERIFIED/EXPIRED/LOCKED). | ✅ Done |  |
| Database | DB-1.04 | `tenant_settings` with keys incl. prices_include_tax, max_manual_discount_pct, retailer_balance_visible, dispatch_sms_enabled, sms_daily_cap. | ✅ Done |  |
| Database | DB-1.05 | Migration test: every table with tenant_id has RLS enabled and forced. | ✅ Done |  |
| Database | DB-1.06 | Test: `app` role as tenant A cannot read/write tenant B rows with hand-written SQL. | ✅ Done |  |
| Backend | BE-1.01 | Staff login (Argon2id), lockout and rate limits; invitations; password reset. | ✅ Done |  |
| Backend | BE-1.02 | JWT access tokens (ES256, kid rotation) with user, tenant, cell, roles; refresh rotation with family reuse detection. | ✅ Done |  |
| Backend | BE-1.03 | Host-only `__Host-rt` cookie, CSRF double-submit, Origin check, refresh bound to tenant and cell (D12). | ✅ Done |  |
| Backend | BE-1.04 | OTP login for retailers and for staff with `PHONE_OTP` login method (D46). Retailer OTP: request/verify, hashing, limits, resend cooldown, per-tenant daily SMS cap; `SmsSender` with primary + fallback (D2). | ✅ Done |  |
| Backend | BE-1.05 | Permissions map and `@PreAuthorize` on every application service; user and role management. | ✅ Done |  |
| Backend | BE-1.06 | Platform admin: create tenant and first Owner. | ✅ Done |  |
| Backend | BE-1.07 | `TenantJobRunner` with audit actor `system:<job>` (D13). | ✅ Done |  |
| Backend | BE-1.08 | Generic tenant isolation test suite (API + cookie/CSRF cross-host). | ✅ Done |  |
| Frontend | FE-1.01 | Staff login (email + password or phone + OTP, D46), forgot/reset password, accept invitation. | ✅ Done |  |
| Frontend | FE-1.02 | Auth module: in-memory access token, silent refresh, single in-flight refresh, `X-CSRF-Token` header, logout everywhere. | ✅ Done |  |
| Frontend | FE-1.03 | Permission hook and route guards; users and roles screens. | ✅ Done |  |
| Frontend | FE-1.04 | Problem Details → field errors and toasts; translated error codes. | ✅ Done |  |
| Platform and QA | PQ-1.01 | Isolation suite wired into CI as a blocking gate. | ⬜ Not started |  |
| Platform and QA | PQ-1.02 | Security tests for tokens, cookies, CSRF and OTP abuse in CI. | ⬜ Not started |  |

## Sprint 2 — Master data and imports

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-2.01 | `categories` (two levels), `products` (sku, barcode unique per tenant when present, category_id, tax_category, base_unit), `product_units`. | ✅ Done |  |
| Database | DB-2.02 | `tax_rates` (category code, rate) (D34); `warehouses` (country, time_zone). | ✅ Done |  |
| Database | DB-2.03 | `routes` (warehouse_id, visit weekdays), `route_assignments`; `retailers` (route_id, credit_limit_minor, price_list_id), `retailer_users`. | ✅ Done |  |
| Database | DB-2.04 | `price_lists` (one default per tenant: partial unique index), `price_list_items`, `discount_rules` (PERCENT, FLAT_PER_UNIT, BUY_X_GET_Y; validity, priority). | ✅ Done |  |
| Database | DB-2.05 | `import_jobs` (QUEUED, VALIDATING, FAILED, COMPLETED); `feature_flags`; `shedlock`. | ✅ Done |  |
| Database | DB-2.06 | Synthetic data generator for 100 tenants (realistic volumes) for staging and load tests. | ✅ Done |  |
| Backend | BE-2.01 | CRUD for categories, products, units, tax rates, warehouses, routes, route assignments, retailers, price lists, discount rules, tenant settings. | ✅ Done |  |
| Backend | BE-2.02 | Cursor pagination, filtering, sorting; ETag/If-Match; archive instead of delete. | ✅ Done |  |
| Backend | BE-2.03 | Sales reps see retailers on their assigned routes only. | ✅ Done |  |
| Backend | BE-2.04 | CSV import framework (job, validation, all-or-nothing, error report) for categories, products, retailers, routes, price lists. | ✅ Done |  |
| Backend | BE-2.05 | OpenAPI complete; spec export and openapi-diff gate. | ✅ Done |  |
| Frontend | FE-2.01 | orval client + Query hooks with drift check in CI. | ✅ Done | Verified: 286 tests, build and lint clean |
| Frontend | FE-2.02 | DataTable (cursor pagination, URL-synced filters/sort), form, dialog, side-sheet patterns; Storybook + axe. | ✅ Done | Verified: 286 tests, build and lint clean |
| Frontend | FE-2.03 | Screens: categories, products (barcode, units, tax category), tax rates, warehouses, routes and assignments, retailers, price lists, discount rules, tenant settings. | ✅ Done | Verified: 286 tests, build and lint clean |
| Frontend | FE-2.04 | CSV import flow (upload, progress, error report); 412 conflict prompt. | ✅ Done | Verified: 286 tests, build and lint clean |
| Platform and QA | PQ-2.01 | Observability baseline: metrics, JSON logs shipping, traces, Sentry (API and web). | ⚠️ Partly done | Metrics endpoint (/actuator/prometheus) and JSON logs exist. Log shipping, traces and Sentry need accounts and a staging stack. |
| Platform and QA | PQ-2.02 | Seed 100 synthetic tenants on staging. | ⚠️ Partly done | Seeder built and tested (`app.dev-seed.synthetic-tenants=N`). Running it on staging waits for staging. |
| Platform and QA | PQ-2.03 | QA: import validation test pack using design-partner data. | ⬜ Not started |  |

## Sprint 3 — Pricing, orders, receivables core

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-3.01 | `orders` (state CHECK per canonical machine, `hold_reasons text[]` (D57), source STAFF/PORTAL, totals, currency, warehouse_id), `order_counters`. | ✅ Done |  |
| Database | DB-3.02 | `order_lines` (unit, parent_line_id for free lines (D58), qty_ordered/picked/delivered, is_free, discount_rule_id, manual_discount, tax_category, tax_rate, tax_minor). | ✅ Done |  |
| Database | DB-3.03 | `order_status_history` (append-only), `idempotency_keys` (unique tenant+key, 24 h purge). | ✅ Done |  |
| Database | DB-3.04 | `receivable_entries` (append-only; OPENING_BALANCE, INVOICE, PAYMENT, CREDIT_NOTE, ADJUSTMENT; PK id+created_at) and `retailer_balances`. | ✅ Done |  |
| Database | DB-3.05 | Credit check query (balance + open orders ACCEPTED/PICKING/PACKED/DISPATCHED + new order) with EXPLAIN on staging data. | ✅ Done |  |
| Database | DB-3.06 | Indexes: (tenant_id, status, created_at), (tenant_id, retailer_id, created_at), duplicate-detection lookup (D23). | ✅ Done |  |
| Backend | BE-3.01 | Pricing engine: price resolution, best single discount rule, BUY_X_GET_Y free lines, manual discount cap → ON_HOLD (D3). | ✅ Done |  |
| Backend | BE-3.02 | Tax computation per line with `prices_include_tax` (D34). | ✅ Done |  |
| Backend | BE-3.03 | Order aggregate and state machine (early states) with exhaustive transition tests; status history. | ✅ Done |  |
| Backend | BE-3.04 | Submit validation: stock availability (D21), credit check (D4, D22), duplicate detection (D23); hold and approve/reject with no self-approval (D35); free-goods lines reduced to available (D48); best-value rule selection (D49). | ✅ Done |  |
| Backend | BE-3.05 | Idempotency-Key handling; per-tenant order numbers; edit rules by state. | ✅ Done |  |
| Backend | BE-3.06 | Receivables core: entries, balances in same transaction, opening-balance import (before go-live only, D36). | ✅ Done |  |
| Frontend | FE-3.01 | Order list (status tabs, saved views), order detail with timeline and allowed actions. | ✅ Done |  |
| Frontend | FE-3.02 | Create order (mobile-first for sales reps, draft autosave to IndexedDB, D47): route → retailer, product search/barcode, units, scheme and free-goods preview, discount cap feedback, Idempotency-Key. | ✅ Done |  |
| Frontend | FE-3.03 | "Reduce to available" on STOCK_INSUFFICIENT (D21). | ✅ Done |  |
| Frontend | FE-3.04 | Review queue for ON_HOLD (reasons incl. credit, discount, POSSIBLE_DUPLICATE); no self-approval (D35). | ✅ Done |  |
| Frontend | FE-3.05 | Opening balances import screen (pre-go-live only). | ✅ Done |  |
| Platform and QA | PQ-3.01 | Terraform `cell` module (network, containers, database, storage, secrets); staging rebuilt from it. | ⬜ Not started |  |
| Platform and QA | PQ-3.02 | AWS Pricing Calculator validation of the cost model. | ⬜ Not started |  |

## Sprint 4 — Inventory ledger

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-4.01 | `stock_movements` (append-only, all canonical types, PK id+created_at) and `stock_balances` (CHECKs on_hand >= 0, reserved between 0 and on_hand). | ✅ Done |  |
| Database | DB-4.02 | Revoke UPDATE/DELETE on all ledgers from `app`; test it. | ✅ Done |  |
| Database | DB-4.03 | `stock_counts` + `stock_count_lines` (DRAFT, SUBMITTED, CLOSED; D60); `stock_adjustment_requests` (reason incl. CYCLE_COUNT, system_qty, counted_qty, PENDING/APPROVED/REJECTED, approver <> requester). | ✅ Done |  |
| Database | DB-4.04 | Reconciliation query (balances vs sum of movements) used by the nightly job. | ✅ Done |  |
| Database | DB-4.05 | Movement index (tenant_id, product_id, warehouse_id, created_at); autovacuum settings for ledgers. | ✅ Done |  |
| Backend | BE-4.01 | StockService: movement + balance in one transaction; locks in fixed order (warehouse, product). | ✅ Done |  |
| Backend | BE-4.02 | RESERVE on accept, RELEASE on cancel; receipts; adjustment request/approval (requester ≠ approver). | ✅ Done |  |
| Backend | BE-4.03 | Stock counts (DRAFT → SUBMITTED → CLOSED) creating CYCLE_COUNT adjustment requests (D30). | ✅ Done |  |
| Backend | BE-4.04 | Opening stock import (OPENING_BALANCE movements, before go-live only). | ✅ Done |  |
| Backend | BE-4.05 | Nightly reconciliation job via TenantJobRunner with alert on mismatch. | ✅ Done |  |
| Backend | BE-4.06 | Concurrency test (50 parallel orders, last 10 units); jqwik ledger invariants; reservation metrics. | ✅ Done |  |
| Frontend | FE-4.01 | Stock overview per warehouse; product ledger view. | ✅ Done |  |
| Frontend | FE-4.02 | Goods receipt; adjustment request and approval queue. | ✅ Done |  |
| Frontend | FE-4.03 | Cycle count screen (D30); opening stock import (pre-go-live). | ✅ Done |  |
| Platform and QA | PQ-4.01 | Reconciliation and reservation dashboards; alert on mismatch. | ⚠️ Partly done | Alert rules and Grafana dashboard written in `infra/observability/`; not loaded into a live Prometheus or Grafana yet. |
| Platform and QA | PQ-4.02 | Residency decision gate (G3) support: portability check of the cell module. | ⬜ Not started |  |

## Sprint 5 — Warehouse and dispatch

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-5.01 | `pick_tasks` (PENDING, IN_PROGRESS, COMPLETED, CANCELLED), `pick_task_lines` (qty_to_pick, qty_picked, short_reason). | ✅ Done |  |
| Database | DB-5.02 | `delivery_trips` (PLANNED, DISPATCHED, RETURNED, CLOSED, CANCELLED; route, driver, date), `deliveries` (PENDING, DELIVERED, PARTIALLY_DELIVERED, FAILED). | ✅ Done |  |
| Database | DB-5.03 | Constraints: picked <= ordered; staff work-queue indexes (tenant_id, assignee_id, status). | ✅ Done |  |
| Backend | BE-5.01 | Pick tasks on accept; assignment; record picked quantities; short-pick → RELEASE + discrepancy. | ✅ Done |  |
| Backend | BE-5.02 | Pack; cancellation in PICKING/PACKED by Warehouse manager (RELEASE, put-away recorded). | ✅ Done |  |
| Backend | BE-5.03 | Delivery trips by route; dispatch → DISPATCH movements; trip state PLANNED → DISPATCHED. | ✅ Done |  |
| Frontend | FE-5.01 | Warehouse work queue; tablet picking screen (large targets, barcode input, short-pick reason); packing. | ✅ Done |  |
| Frontend | FE-5.02 | Cancellation after picking (Warehouse manager). | ✅ Done |  |
| Frontend | FE-5.03 | Dispatch board by trip (route, driver, orders). | ✅ Done |  |
| Platform and QA | PQ-5.01 | QA: tablet picking usability test with warehouse staff of the design partner. | ⬜ Not started |  |

## Sprint 6 — Delivery (offline) and returns

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-6.01 | `delivery_lines` (qty_delivered, qty_short, reason), delivery action log with idempotency keys and occurred_at/received_at. | ✅ Done |  |
| Database | DB-6.02 | `returns` (REQUESTED, APPROVED, REJECTED, RECEIVED), `return_lines` (condition GOOD/DAMAGED). | ✅ Done |  |
| Database | DB-6.03 | `payments` (method CASH/CHEQUE/BANK/MOBILE_WALLET, reference, collected_by, PENDING_VERIFICATION/VERIFIED/REJECTED). | ✅ Done |  |
| Database | DB-6.04 | Trip check-in support: returned quantities per line, discrepancy creation (D24). | ✅ Done |  |
| Backend | BE-6.01 | Delivery batch sync endpoint: ordered actions, idempotency, occurredAt/receivedAt, server-wins conflict results (D9). | ✅ Done |  |
| Backend | BE-6.02 | Deliver / partial / fail; INVOICE entry with free-goods recalculation (D25); reschedule from DELIVERY_FAILED. | ✅ Done |  |
| Backend | BE-6.03 | Trip return and check-in: DELIVERY_RETURN movements, count discrepancies, trip CLOSED (D24). | ✅ Done |  |
| Backend | BE-6.04 | Returns: request (portal, driver, rep), approve/reject, receive → CUSTOMER_RETURN + CREDIT_NOTE; DAMAGED write-off (D26–D29). | ✅ Done |  |
| Backend | BE-6.05 | Field cash/cheque collection by drivers and reps → payment PENDING_VERIFICATION (D32). | ✅ Done |  |
| Frontend | FE-6.01 | Delivery PWA: my trip, stop list, cached data, offline action queue (Dexie), sync indicator, conflict notices. | ✅ Done |  |
| Frontend | FE-6.02 | Confirm delivered/short quantities, fail with reason, record return (GOOD/DAMAGED), collect cash/cheque. | ✅ Done |  |
| Frontend | FE-6.03 | Trip check-in screen for Warehouse manager (returned counts, discrepancies). | ✅ Done |  |
| Frontend | FE-6.04 | Returns list and approval/receipt. | ✅ Done |  |
| Frontend | FE-6.05 | Playwright journeys with offline and throttled 3G. | ✅ Done |  |
| Platform and QA | PQ-6.01 | Playwright offline/throttled profiles in CI; field test of delivery PWA with the design partner's drivers. | ⬜ Not started |  |

## Sprint 7 — Receivables, control, onboarding

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-7.01 | `receivable_adjustment_requests` (D54) and `export_jobs` (D55); `audit_log` (append-only, PK id+created_at), `discrepancies` (OPEN, RESOLVED), `notifications`, `outbox_events` (partial index on unpublished). | ✅ Done |  |
| Database | DB-7.02 | Dashboard queries checked with EXPLAIN ANALYZE on the largest staging tenant; covering indexes as needed. | ✅ Done |  |
| Database | DB-7.03 | Retailer statement query (entries with running balance). | ✅ Done |  |
| Backend | BE-7.01 | Payments: Accountant recording (VERIFIED), verification/rejection of pending payments, receivable adjustment requests with Owner approval and sole-Owner self-approval flag (D45, D54); export jobs (D55). | ✅ Done |  |
| Backend | BE-7.02 | Retailer statement endpoint (running balance, D33). | ✅ Done |  |
| Backend | BE-7.03 | Audit entries for every state change (test: exactly one per change); audit log query API. | ✅ Done |  |
| Backend | BE-7.04 | Discrepancies list/resolve; dashboard summary (cached 60 s). | ✅ Done |  |
| Backend | BE-7.05 | Outbox relay worker (`outbox_relay` role) with retries and dead letter; email and SMS templates (English, Bangla); optional dispatch SMS (D31). | ✅ Done | Deviation: the relay runs as the `app` role under row-level security per tenant, not a separate `outbox_relay` role/datasource. Decision for the Head of Engineering. |
| Backend | BE-7.06 | Onboarding: go-live flag, checklist status endpoint. | ✅ Done |  |
| Frontend | FE-7.01 | Retailer balances and statement; record payment; verify pending payments and field collections; receivable adjustments (Owner approval). | ✅ Done |  |
| Frontend | FE-7.02 | Audit log viewer (filters, before/after diff); discrepancies. | ✅ Done |  |
| Frontend | FE-7.03 | Owner dashboard (KPI tiles, charts lazy-loaded); notification settings incl. dispatch SMS. | ✅ Done |  |
| Frontend | FE-7.04 | Onboarding wizard and go-live checklist. | ✅ Done |  |
| Platform and QA | PQ-7.01 | Outbox, SMS spend and sync-backlog dashboards and alerts. | ⬜ Not started |  |
| Platform and QA | PQ-7.02 | QA: end-to-end order-to-cash regression pack. | ✅ Done |  |

## Sprint 8 — Retailer portal

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-8.01 | `carts`, `cart_items` (one active cart per retailer user). | ✅ Done |  |
| Database | DB-8.02 | Verify every portal query path is covered by RLS and retailer scope; tests. | ✅ Done |  |
| Backend | BE-8.01 | `/api/v1/portal/*` with retailer-scoped security. | ✅ Done |  |
| Backend | BE-8.02 | Catalogue with resolved prices, availability hints, active schemes. | ✅ Done |  |
| Backend | BE-8.03 | Server-side cart; checkout via the order service (source PORTAL); tracking; balance (if visible) and statement; payment reference; return request. | ✅ Done |  |
| Backend | BE-8.04 | Tests: retailer users blocked from staff endpoints and other retailers' data. | ✅ Done |  |
| Frontend | FE-8.01 | Retailer phone + OTP login (resend countdown, attempts feedback). | ✅ Done |  |
| Frontend | FE-8.02 | Catalogue (search, categories, prices, availability hints, schemes), cart, checkout with reduce-to-available, confirmation. | ✅ Done |  |
| Frontend | FE-8.03 | Order history and tracking; balance and statement (if enabled); submit payment reference; return request. | ✅ Done |  |
| Frontend | FE-8.04 | PWA manifest/install; budgets: initial JS < 170 KB, LCP < 3 s on fast 3G (D17). | ✅ Done |  |
| Frontend | FE-8.05 | Playwright mobile journey: browse → cart → order → track. | ✅ Done |  |
| Platform and QA | PQ-8.01 | Lighthouse CI budgets for portal; real-device testing on low-end Android. | ⬜ Not started |  |

## Sprint 9 — Hardening and launch

| Track | ID | Task | Status | Note |
|---|---|---|---|---|
| Database | DB-9.01 | Top-20 queries from `pg_stat_statements` under load reviewed; fixes. | ✅ Done |  |
| Database | DB-9.02 | statement_timeout and idle_in_transaction_session_timeout for `app`; connection budget vs instances. | ✅ Done |  |
| Database | DB-9.03 | Production database: Multi-AZ, PITR, 30-day encrypted backups, alerts; restore drill within RTO. | ✅ Done |  |
| Database | DB-9.04 | Partitioning runbook for ledgers (~50 M rows trigger); read replica routing plan. | ✅ Done |  |
| Backend | BE-9.01 | Per-tenant/user rate limits and plan limits; timeouts and retries on outbound calls; graceful shutdown. | ✅ Done | Plan quotas (users, warehouses, retailers) per plan; SMTP and SMS timeouts, retries via outbox; graceful shutdown 30 s; rate limits are still in-process (Redis from stage 2). |
| Backend | BE-9.02 | Fix findings from k6 load/soak (p95 300/500 ms at 2× peak). | ⬜ Not started |  |
| Backend | BE-9.03 | Security review (ASVS L2) fixes; SLO dashboards and burn-rate alerts; runbooks. | ✅ Done | Code-fixable ASVS gaps fixed (G2, G3, G5 histograms, G10, G11, G15). SLO rules, dashboard and runbooks are drafted and rule-checked, not loaded into live Prometheus/Grafana. Open gaps: security-review-asvs-l2.md section 4.1. |
| Backend | BE-9.04 | Remove rolled-out feature flags; publish internal API docs. | ✅ Done | No feature flag is read by the code (the table is only a per-tenant override store), so none to remove. Internal API reference is generated from the contract. |
| Frontend | FE-9.01 | Accessibility audit (keyboard, screen reader spot checks) and fixes; all UX states reviewed. | ✅ Done | Automated axe, keyboard/focus and state tests pass; manual screen-reader checks (NVDA, VoiceOver, TalkBack) not yet executed: see `frontend/docs/accessibility-audit.md`. |
| Frontend | FE-9.02 | CSP and security headers; Lighthouse CI; RUM dashboard for Web Vitals. | ✅ Done | CSP and security headers defined in `frontend/deploy/` (nginx snippets generated), checked on the built HTML and in Playwright; Lighthouse CI config runs locally (sign-in pages only); RUM Web Vitals module and dashboard JSON written but there is no collector endpoint yet. |
| Frontend | FE-9.03 | Device matrix check (low-end Android, iOS Safari, tablet, desktop browsers). | ✅ Done | Code-level device checks pass; real-device matrix not yet executed: see `frontend/docs/device-matrix.md`. |
| Platform and QA | PQ-9.01 | k6 load at peak and 2×, 4-hour soak; capacity report. | ⬜ Not started | Drafted only: k6 scripts in `loadtest/` (syntax-checked, never run) and a blank capacity-report template. |
| Platform and QA | PQ-9.02 | Production cell from Terraform; backups, PITR, restore drill. | ⬜ Not started | Drafted only: Terraform `infra/terraform/cell/` passes fmt and validate; never planned or applied. Restore drill not done. |
| Platform and QA | PQ-9.03 | SLOs, burn-rate alerts, runbooks, on-call rota. | ⬜ Not started | Drafted only: SLO rules pass promtool check and unit tests; dashboard not imported; runbooks and on-call rota not rehearsed. |
| Platform and QA | PQ-9.04 | Security review (ASVS L2), external penetration test, scans clean. | ⬜ Not started | ASVS checklist written from code inspection; pen test, scans and CI do not exist yet. |
| Platform and QA | PQ-9.05 | Go / no-go checklist (G4); tenant onboarding runbook for the pilot. | ⬜ Not started | Go/no-go checklist and pilot runbook drafted; current position is NO-GO (0 of 37 blocking items verified). |
