| | |
|---|---|
| **Status** | Issued |
| **From** | Development Team Lead |
| **To** | DBMS Lead |
| **Version** | 1.0 |
| **Date** | 2026-12-16 |

# Assignment — DBMS Lead

> You own the **data layer** of the platform: the PostgreSQL 18 schema, migrations, row-level security, the stock and receivables ledgers, query performance, data imports and database operations. Correct data is the product's core promise — stock that is never oversold and balances that always reconcile — so your work is on the critical path of every sprint.

---

## 1. What you own

**You own**
- Every Flyway migration in `backend/src/main/resources/db/migration` (you are CODEOWNER).
- Database roles and grants: `migrator`, `app`, `outbox_relay`, `maintenance`, `platform_console` (D13, D62).
- Row-level security policies and the tests that prove isolation at database level.
- Ledger design and SQL: `stock_movements`/`stock_balances`, `receivable_entries`/`retailer_balances`, locking order, reconciliation.
- Indexes, query plans, statement timeouts, connection budget, autovacuum.
- Data-heavy backend jobs (assigned from the backend backlog): CSV import framework (BE-2.04), opening-balance import (BE-3.06), opening-stock import (BE-4.04), nightly reconciliation job (BE-4.05).
- Synthetic data for 100 tenants and the staging seed.
- Database operations: backups, PITR, restore drill, partitioning and replica runbooks.

**You do not own** (but you review): JPA entities and repositories (Backend Lead writes, you approve every repository/query PR), service-level business rules, API endpoints.

## 2. Read first (handoff package)

| Priority | Document | Focus |
|---|---|---|
| 1 | 03 Decision Record | D3–D8, D13, D21–D28, D33–D36, D54–D70 (all data-affecting decisions) |
| 2 | **08 Database Design** | All of it — this is your specification |
| 3 | 04 System Architecture | Sections 5 (tenant context), 6 (scaling), 7 (DR) |
| 4 | 06 Engineering Standards | Section 5 (database standards) |
| 5 | 09 API Design | Section 3 resource-to-table map; idempotency |
| 6 | 12 Backlog — Database | Your task list |

## 3. Sprint-by-sprint assignments

Due dates are end of the given week. Migrations for a sprint are due on **sprint day 3** so the Backend Lead can build on them.

| Sprint (weeks) | Tasks | Deliverable | Hand-off to |
|---|---|---|---|
| **0** (1–2) | DB-0.01 – DB-0.06 | Docker Compose services; DB roles and grants; Flyway; V1 `tenants`; RLS framework; extensions | Backend Lead (day 3): roles + RLS helper ready for tenant resolution (BE-0.04) |
| **1** (3–4) | DB-1.01 – DB-1.06 | Identity tables, `tenant_settings`, RLS-enforced test and cross-tenant SQL test | Backend Lead: identity schema for auth (BE-1.01–1.04) |
| **2** (5–6) | DB-2.01 – DB-2.06; **BE-2.04**; **PQ-2.02** | Catalogue, routes, retailers, pricing, tax, jobs tables; CSV import framework; 100-tenant synthetic data on staging | Backend Lead: master-data schema; Frontend Lead: import job API behaviour (with Backend Lead) |
| **3** (7–8) | DB-3.01 – DB-3.06; **BE-3.06** | Orders, lines, history, idempotency, receivables ledger; credit-check SQL with EXPLAIN; opening-balance import | Backend Lead: credit-check query and order schema for submit validation (BE-3.04) |
| **4** (9–10) | DB-4.01 – DB-4.05; **BE-4.04**, **BE-4.05**; **PQ-4.01** | Stock ledger, counts, adjustments; append-only grants; opening-stock import; reconciliation job and dashboard | Backend Lead: locking SQL for StockService (BE-4.01). **Milestone M2** depends on you |
| **5** (11–12) | DB-5.01 – DB-5.03 | Pick tasks, trips, deliveries; quantity constraints; work-queue indexes | Backend Lead (warehouse/dispatch) |
| **6** (13–14) | DB-6.01 – DB-6.04 | Delivery lines and action log (7-day idempotency retention, D64); returns; payments; check-in support | Backend Lead (offline sync BE-6.01, check-in BE-6.03) |
| **7** (15–16) | DB-7.01 – DB-7.03 | Adjustment requests, exports, audit log, discrepancies, notifications, outbox; dashboard and statement queries | Backend Lead; Frontend Lead (dashboard performance) |
| **8** (17–18) | DB-8.01 – DB-8.02 | Carts; portal RLS/scope verification | Backend Lead (portal BE-8.x) |
| **9** (19–20) | DB-9.01 – DB-9.04; database part of **PQ-9.02** | Query review under load; timeouts and connection budget; production DB with PITR; restore drill; partitioning and replica runbooks | Platform Engineer (production cell); **Gate G4** |

## 4. Quality bars you are accountable for

| Bar | Target |
|---|---|
| Tenant isolation | Every tenant table has RLS **enabled and forced**; migration test fails otherwise; cross-tenant SQL test green on every build |
| Ledger integrity | UPDATE/DELETE revoked on all ledgers; nightly reconciliation reports **zero** mismatches on staging |
| Concurrency | 50 parallel orders for the last 10 units never oversell (joint test with Backend, BE-4.06) |
| Performance | Every new query on a large table checked with EXPLAIN ANALYZE on the 100-tenant dataset; API p95 300 ms reads / 500 ms writes at peak |
| Migrations | Forward-only, backward compatible (expand and contract), `CREATE INDEX CONCURRENTLY` on large tables |
| Recovery | Restore drill inside the 1-hour in-region RTO (D70) before launch |

## 5. Interfaces with other leads

| With | You provide | You need |
|---|---|---|
| Backend Lead | Merged migrations by sprint day 3; reviewed SQL for locking, credit check, reconciliation; approval on every repository/query PR | Entity and repository PRs early enough to review; notice of any new query pattern |
| Frontend Lead | Realistic seed data on staging for every sprint demo; import error-report format | Import CSV templates agreed with the Product Designer |
| Platform Engineer | Database requirements for Terraform cell module (sizes, parameters, roles) | Staging/production database access, backups, monitoring |
| QA Engineer | Test data sets (design-partner-like and edge cases) | Data-related defects routed to you |

## 6. Risks you own

| Risk | Your mitigation |
|---|---|
| Cross-tenant leak through a missed policy | RLS test that scans the catalogue for any tenant table without forced RLS; run on every build |
| Deadlocks under load | Enforce warehouse → product lock order; deadlock monitoring from Sprint 4 |
| Slow queries as data grows | Tenant-first indexes; EXPLAIN on staging data; `pg_stat_statements` review every sprint |
| Ledger drift | Append-only grants, same-transaction balances, reconciliation alerts |
| Migration breaks running instances | Expand-and-contract only; migration review checklist |

## 7. Your first five days

1. Read the documents in section 2; list every gap you find in doc 08 as `docs` issues.
2. Confirm or challenge this assignment by **day 3**.
3. Day 1–2: DB-0.01 (Compose) and DB-0.02 (roles) — the whole team needs them to start.
4. Day 3: DB-0.03 – DB-0.05 merged (Flyway, V1, RLS framework).
5. Day 4: joint review of docs 08/09/10 with the other leads.
6. Day 5: agree the Sprint 1 migration plan with the Backend Lead.

## 8. Reporting

- Daily stand-up: progress, blockers.
- Lead sync (Monday/Thursday): sprint risk status (green/amber/red), schema changes planned.
- End of each sprint: short note — migrations merged, query review findings, reconciliation status.
