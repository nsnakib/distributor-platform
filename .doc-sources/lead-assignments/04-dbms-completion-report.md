| | |
|---|---|
| **Status** | Submitted for review |
| **From** | DBMS Lead |
| **To** | Development Team Lead; Head of Engineering; Backend Lead (section 4) |
| **Version** | 1.0 |
| **Date** | 2026-12-16 |

# DBMS Completion Report: Sprints 0–9

> All 45 database backlog items (DB-0.01 to DB-9.04) are implemented as Flyway migrations, scripts and runbooks, and are proven by automated tests on PostgreSQL 18.
> - Six items need a decision or an action from someone else (section 5).
> - The four backend jobs assigned to the DBMS lead (BE-2.04, BE-3.06, BE-4.04, BE-4.05) wait for the backend skeleton. The SQL they call is done and tested.

---

## 1. Evidence summary

| Check | Command | Result |
|---|---|---|
| Schema builds from zero | `database/scripts/test.sh` | 19 versioned migrations, 1 repeatable, schema guards clean |
| Test suite | `database/scripts/test.sh` | **12 test files, all pass** |
| Cross-tenant isolation | test 90 | **100 table checks** (read, update, move, delete, insert) for both tenants; no tenant context means 0 rows everywhere |
| Concurrency | `database/scripts/concurrency.sh` | 32 parallel sessions: no oversell, **0 deadlocks**; credit: exactly 5 of 100 concurrent orders accepted (correct) |
| Scale data | `database/scripts/seed.sh` | 100 tenants, 143 k orders, 644 k lines, 1.26 M stock movements; **all 100 tenants reconcile** |
| Hot queries | `database/scripts/perf.sh` | **26 of 26 within target** on the largest tenant (most under 1 ms); no sequential scans on large tables |
| Load | `database/scripts/perf.sh` | **13,327 tps**, 0 failed, 2.4 ms average over 800 k transactions |
| Partitioning | `database/scripts/rehearse_partitioning.sh` | 4 ledgers converted with no history rewrite; tests re-pass on partitioned tables |
| Restore drill | `database/scripts/restore_drill.sh` | PITR into a fresh instance in **39 s** (target under 1 h); every check passed; 100 tenants reconcile |
| Production infra | `terraform validate` | Module valid (not applied; needs an AWS account) |

## 2. Status per sprint

| Sprint | Items | Delivered |
|---|---|---|
| 0 | DB-0.01 – 0.06 | Docker Compose (Postgres 18, Mailpit, SMS sink, S3 stand-in); 5 roles with timeouts and limits; Flyway with validate-on-migrate; tenants; RLS framework; extensions |
| 1 | DB-1.01 – 1.06 | Users, roles, platform admins (outside tenant data), sessions, invitations, OTP, settings; isolation tests |
| 2 | DB-2.01 – 2.06 | Catalogue, tax rates, warehouses, routes, retailers, pricing, discounts, imports, flags, shedlock; 100-tenant generator |
| 3 | DB-3.01 – 3.06 | Orders with state rules, lines with free lines, history ledger, counters, idempotency; receivables ledger and balances; credit check; indexes |
| 4 | DB-4.01 – 4.05 | Stock ledger and balances with per-type delta rules; append-only enforcement; counts and adjustments; reconciliation; autovacuum settings |
| 5 | DB-5.01 – 5.03 | Pick tasks, trips, deliveries; picked ≤ ordered; work-queue indexes |
| 6 | DB-6.01 – 6.04 | Delivery lines, returns, payments, trip check-in variances, discrepancies |
| 7 | DB-7.01 – 7.03 | Adjustment approvals, exports, audit, outbox, notifications; dashboard queries; retailer statement with running balance |
| 8 | DB-8.01 – 8.02 | Carts; portal scope covered by RLS and the isolation suite |
| 9 | DB-9.01 – 9.04 | Load review (no fixes needed); connection budget; Terraform module, backup runbook and timed drill; partitioning and read-replica runbook |
| Extra | Design 9.3 | `core.purge_tenant`: two approvers, 30-day grace, batched, the only path that may delete ledger rows; tested |

## 3. Defects found and fixed during the work

| # | Defect | Severity | Fix |
|---|---|---|---|
| 1 | **New ledger partitions were readable by `app` without RLS.** Partitions inherit default grants but not the parent's policies, so a direct query bypassed tenant isolation. | **High (security)** | Partitions get privileges revoked and RLS enabled; a new schema guard fails any migration that breaks this; a test asserts it |
| 2 | Ledger actor CHECKs were NULL-unsafe on 4 ledgers, so a row could pass with no actor | Medium | `coalesce(...)` in all four |
| 3 | DRAFT → CANCELLED was blocked by the order-number rule | Medium | Constraint rewritten per status |
| 4 | A pending delivery could carry an invoice number | Medium | Invoice CHECK tied to the delivered states |
| 5 | Partition helper overlapped the legacy partition after conversion | Medium | Skips months already covered |
| 6 | A restored instance refuses to start when `max_connections` is lower than the source | Ops | Documented in the restore runbook and the drill script |

## 4. Notes for the Backend Lead (please read before writing repositories)

1. **Set the tenant on every transaction.** The first statement must be `SELECT set_config('app.tenant_id', ?, true)`. Connect as `app`, with Hikari `autoCommit=false`.
2. **Don't insert `retailer_balances`.** A database trigger creates it with the retailer.
3. **Ledger rules:**
   - Write each ledger row and its balance update in one transaction.
   - Lock `stock_balances` rows in (warehouse, product) order.
   - Call `core.credit_check()` last, just before the status change.
4. **Value lists follow the API design:**
   - payment methods: CASH, CHEQUE, BANK_TRANSFER, MOBILE_WALLET
   - delivery failure reasons: SHOP_CLOSED, RETAILER_REFUSED, NO_PAYMENT, ADDRESS_NOT_FOUND, VEHICLE_ISSUE, OTHER
   - adjustment reasons: CYCLE_COUNT, DAMAGED, EXPIRED, LOST, FOUND, OTHER
   - discrepancy types: SHORT_PICK, CHECK_IN_VARIANCE, REJECTED_RETURN, ADJUSTMENT, RECONCILIATION
5. **Use the query functions instead of re-writing the SQL:** `next_document_number`, `credit_check`, `find_possible_duplicate`, the three reconciliations, `retailer_statement`, `dashboard_*`, `stock_accuracy`, `trip_checkin_variances`.
6. **Pools and timeouts:** 10 per API instance and 5 per worker. `app` has a 5 s statement timeout, 3 s lock timeout and 30 s idle-in-transaction timeout.

## 5. Decisions and actions needed

| # | Item | Owner | Ask |
|---|---|---|---|
| 1 | **MinIO images could not be pulled** in our network, so local S3 uses `adobe/s3mock`. | Head of Engineering | Accept the substitute for local use, or get the MinIO registry unblocked |
| 2 | **The database design's value lists differ from the API design.** The schema follows the API, and CASH_HANDOVER was dropped. | Head of Engineering | Approve; update the database design document |
| 3 | `audit_log`, `outbox_events` and `discrepancies` were built earlier than planned (Sprint 0–4 instead of 7), because earlier tables reference them. | Development Team Lead | Note in the plan |
| 4 | **RLS is enabled but not FORCED** (DB-1.05 says "forced"). The owner `migrator` must bypass RLS for migrations and the tenant purge; `app` never owns tables. | Head of Engineering | Confirm, and amend DB-1.05's wording |
| 5 | Add the partition privilege rule (defect 1) to database design 8.3. | Head of Engineering | Doc update |
| 6 | Run `terraform plan` in the platform AWS account. | Platform Engineer | Plan and apply for staging |

## 6. Remaining DBMS-owned work

- **BE-2.04, BE-3.06, BE-4.04, BE-4.05 (Java):** import framework, opening balances, opening stock, nightly reconciliation job. All are blocked on BE-0.01, the backend skeleton. The SQL they need is ready.
- **Repository and query PR reviews** for the backend, as they arrive.
- **Repeat the load review on staging** with real traffic shapes before Gate G4.
- **Quarterly restore drill** on the production cell once it exists.

## 7. Where everything is

- `database/README.md`: layout, commands and rules
- `database/runbooks/`: partitioning and replica, backup and restore, connection budget
- `database/reports/explain-report.md`: performance evidence
- `infra/terraform/modules/cell-database/`: production database
