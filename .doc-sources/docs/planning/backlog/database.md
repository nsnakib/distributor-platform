| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Engineering Lead (Backend) |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Database Backlog

> Issue-ready backlog. Each item becomes one GitHub issue when the repository is created (title = ID + text; labels: `database`, `sprint-N`). IDs read `DB-<sprint>.<n>` and line up with the [Project Plan](../project-plan.md). Decisions referenced as Dxx are in the [decision record](../../reviews/2026-12-15-cto-review-resolution.md).

## Sprint 0 — Foundations

- [ ] **DB-0.01** Docker Compose: PostgreSQL 18 (volume, health check), Mailpit, SMS sink, MinIO; `.env.example`.
- [ ] **DB-0.02** Init script creating roles `migrator`, `app`, `outbox_relay`, `maintenance` with documented grants.
- [ ] **DB-0.03** Flyway setup (`db/migration`, `V<n>__<desc>.sql`, validate on start, clean disabled outside local).
- [ ] **DB-0.04** V1 `tenants` (subdomain unique, country, region, cell_id, time_zone, default_currency, locale, plan, status).
- [ ] **DB-0.05** RLS framework: `current_tenant_id()`, policy template, test that missing `app.tenant_id` returns no rows.
- [ ] **DB-0.06** Enable `pg_stat_statements`, `pg_trgm`, `citext`.

## Sprint 1 — Identity, tenancy, sessions

- [ ] **DB-1.01** `users` (email citext, phone E.164, user_type STAFF/RETAILER, status); unique per tenant on email and phone.
- [ ] **DB-1.02** `platform_admins` outside tenant data (TOTP mandatory, D60); `user_roles` (incl. add-on `ORDER_APPROVER`, D53); `user_warehouses` (D60); `refresh_tokens` (family_id, tenant_id, cell_id, token_hash, revoked_at).
- [ ] **DB-1.03** `invitations`, `password_reset_tokens`, `otp_challenges` (code_hash, attempts, status ACTIVE/VERIFIED/EXPIRED/LOCKED).
- [ ] **DB-1.04** `tenant_settings` with keys incl. prices_include_tax, max_manual_discount_pct, retailer_balance_visible, dispatch_sms_enabled, sms_daily_cap.
- [ ] **DB-1.05** Migration test: every table with tenant_id has RLS enabled and forced.
- [ ] **DB-1.06** Test: `app` role as tenant A cannot read/write tenant B rows with hand-written SQL.

## Sprint 2 — Master data and imports

- [ ] **DB-2.01** `categories` (two levels), `products` (sku, barcode unique per tenant when present, category_id, tax_category, base_unit), `product_units`.
- [ ] **DB-2.02** `tax_rates` (category code, rate) (D34); `warehouses` (country, time_zone).
- [ ] **DB-2.03** `routes` (warehouse_id, visit weekdays), `route_assignments`; `retailers` (route_id, credit_limit_minor, price_list_id), `retailer_users`.
- [ ] **DB-2.04** `price_lists` (one default per tenant: partial unique index), `price_list_items`, `discount_rules` (PERCENT, FLAT_PER_UNIT, BUY_X_GET_Y; validity, priority).
- [ ] **DB-2.05** `import_jobs` (QUEUED, VALIDATING, FAILED, COMPLETED); `feature_flags`; `shedlock`.
- [ ] **DB-2.06** Synthetic data generator for 100 tenants (realistic volumes) for staging and load tests.

## Sprint 3 — Pricing, orders, receivables core

- [ ] **DB-3.01** `orders` (state CHECK per canonical machine, `hold_reasons text[]` (D57), source STAFF/PORTAL, totals, currency, warehouse_id), `order_counters`.
- [ ] **DB-3.02** `order_lines` (unit, parent_line_id for free lines (D58), qty_ordered/picked/delivered, is_free, discount_rule_id, manual_discount, tax_category, tax_rate, tax_minor).
- [ ] **DB-3.03** `order_status_history` (append-only), `idempotency_keys` (unique tenant+key, 24 h purge).
- [ ] **DB-3.04** `receivable_entries` (append-only; OPENING_BALANCE, INVOICE, PAYMENT, CREDIT_NOTE, ADJUSTMENT; PK id+created_at) and `retailer_balances`.
- [ ] **DB-3.05** Credit check query (balance + open orders ACCEPTED/PICKING/PACKED/DISPATCHED + new order) with EXPLAIN on staging data.
- [ ] **DB-3.06** Indexes: (tenant_id, status, created_at), (tenant_id, retailer_id, created_at), duplicate-detection lookup (D23).

## Sprint 4 — Inventory ledger

- [ ] **DB-4.01** `stock_movements` (append-only, all canonical types, PK id+created_at) and `stock_balances` (CHECKs on_hand >= 0, reserved between 0 and on_hand).
- [ ] **DB-4.02** Revoke UPDATE/DELETE on all ledgers from `app`; test it.
- [ ] **DB-4.03** `stock_counts` + `stock_count_lines` (DRAFT, SUBMITTED, CLOSED; D60); `stock_adjustment_requests` (reason incl. CYCLE_COUNT, system_qty, counted_qty, PENDING/APPROVED/REJECTED, approver <> requester).
- [ ] **DB-4.04** Reconciliation query (balances vs sum of movements) used by the nightly job.
- [ ] **DB-4.05** Movement index (tenant_id, product_id, warehouse_id, created_at); autovacuum settings for ledgers.

## Sprint 5 — Warehouse and dispatch

- [ ] **DB-5.01** `pick_tasks` (PENDING, IN_PROGRESS, COMPLETED, CANCELLED), `pick_task_lines` (qty_to_pick, qty_picked, short_reason).
- [ ] **DB-5.02** `delivery_trips` (PLANNED, DISPATCHED, RETURNED, CLOSED, CANCELLED; route, driver, date), `deliveries` (PENDING, DELIVERED, PARTIALLY_DELIVERED, FAILED).
- [ ] **DB-5.03** Constraints: picked <= ordered; staff work-queue indexes (tenant_id, assignee_id, status).

## Sprint 6 — Delivery (offline) and returns

- [ ] **DB-6.01** `delivery_lines` (qty_delivered, qty_short, reason), delivery action log with idempotency keys and occurred_at/received_at.
- [ ] **DB-6.02** `returns` (REQUESTED, APPROVED, REJECTED, RECEIVED), `return_lines` (condition GOOD/DAMAGED).
- [ ] **DB-6.03** `payments` (method CASH/CHEQUE/BANK/MOBILE_WALLET, reference, collected_by, PENDING_VERIFICATION/VERIFIED/REJECTED).
- [ ] **DB-6.04** Trip check-in support: returned quantities per line, discrepancy creation (D24).

## Sprint 7 — Receivables, control, onboarding

- [ ] **DB-7.01** `receivable_adjustment_requests` (D54) and `export_jobs` (D55); `audit_log` (append-only, PK id+created_at), `discrepancies` (OPEN, RESOLVED), `notifications`, `outbox_events` (partial index on unpublished).
- [ ] **DB-7.02** Dashboard queries checked with EXPLAIN ANALYZE on the largest staging tenant; covering indexes as needed.
- [ ] **DB-7.03** Retailer statement query (entries with running balance).

## Sprint 8 — Retailer portal

- [ ] **DB-8.01** `carts`, `cart_items` (one active cart per retailer user).
- [ ] **DB-8.02** Verify every portal query path is covered by RLS and retailer scope; tests.

## Sprint 9 — Hardening and launch

- [ ] **DB-9.01** Top-20 queries from `pg_stat_statements` under load reviewed; fixes.
- [ ] **DB-9.02** statement_timeout and idle_in_transaction_session_timeout for `app`; connection budget vs instances.
- [ ] **DB-9.03** Production database: Multi-AZ, PITR, 30-day encrypted backups, alerts; restore drill within RTO.
- [ ] **DB-9.04** Partitioning runbook for ledgers (~50 M rows trigger); read replica routing plan.

## Definition of done

- Reviewed Flyway migration, backward compatible (expand and contract).
- tenant_id, standard columns, RLS and tenant-first indexes on every new tenant table.
- Business rules expressed as constraints; ledgers append-only.
- New queries checked with EXPLAIN ANALYZE on the staging dataset; integration tests on real PostgreSQL.
