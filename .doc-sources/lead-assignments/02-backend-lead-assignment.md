| | |
|---|---|
| **Status** | Issued |
| **From** | Development Team Lead |
| **To** | Backend Lead (with Platform Engineer) |
| **Version** | 1.0 |
| **Date** | 2026-12-16 |

# Assignment — Backend Lead

> You own the **Spring Boot API**: modules, domain rules, security and sessions, the order state machine, stock and receivables services, delivery sync, the portal API and the **API contract** that the frontend builds on. Through the Platform Engineer you also own **CI/CD, environments, infrastructure and observability**. You are CODEOWNER for auth, tenancy, orders, stock and receivables code.

---

## 1. What you own

**You own**
- The `backend/` application: module structure, ArchUnit rules, common building blocks.
- Authentication and sessions: staff login, phone OTP (retailers and staff, D2/D46), JWT, host-only cookies and CSRF (D12), permissions (API doc 4.3).
- Domain logic: pricing and schemes, order state machine, stock services, warehouse, trips, delivery sync, returns, receivables, audit, outbox, notifications, portal API.
- **The OpenAPI contract** — the catalogue of record for endpoints, error codes and permissions (D52).
- All `BE-*` tasks except BE-2.04, BE-3.06, BE-4.04 and BE-4.05 (DBMS Lead).
- Through the **Platform Engineer** (reports to you): repository setup, CI gates, staging and production environments, Terraform cell module, observability, load tests, runbooks.

**You do not own** (but you review): migrations and DB grants (DBMS Lead; you are the second approver), frontend code (you review API usage).

## 2. Read first (handoff package)

| Priority | Document | Focus |
|---|---|---|
| 1 | 03 Decision Record | All of it; memorise the order state machine and D28 entity states |
| 2 | **09 API Design** | All of it — this is your contract |
| 3 | 04 System Architecture | Sections 4 (sessions), 5 (tenant context), 9 (offline), 11 (security) |
| 4 | 06 Engineering Standards | Sections 3, 4, 7, 8 |
| 5 | 08 Database Design | Ledgers, RLS, idempotency, numbering |
| 6 | 02 PRD | Business rules BR-001 onward; acceptance criteria |
| 7 | 13 and 15 Backlogs | Your task lists |

## 3. Sprint-by-sprint assignments

The sprint's **OpenAPI changes are due on sprint day 3** so the Frontend Lead can build against mocks.

| Sprint (weeks) | Backend tasks | Platform tasks (via Platform Engineer) | Deliverable | Hand-off to |
|---|---|---|---|---|
| **0** (1–2) | BE-0.01 – BE-0.05 | PQ-0.01 – PQ-0.04 | Project skeleton, ArchUnit, common blocks, host-based tenant resolution, version endpoint; repo, CODEOWNERS, CI core gates, images, staging deploy, Makefile | Frontend Lead: running API on `*.localhost` (day 5) |
| **1** (3–4) | BE-1.01 – BE-1.08 | PQ-1.01, PQ-1.02 | Staff and OTP login, JWT, cookies/CSRF, permissions, platform admin, TenantJobRunner, isolation suite as a blocking gate | Frontend Lead: auth endpoints + contract (day 3). **Milestone M1** |
| **2** (5–6) | BE-2.01 – BE-2.03, BE-2.05 | PQ-2.01 | Master-data CRUD, pagination/ETag, route scoping, complete OpenAPI with diff gate; observability baseline | Frontend Lead: generated client (orval) works end to end |
| **3** (7–8) | BE-3.01 – BE-3.05 | PQ-3.01, PQ-3.02 | Pricing engine, tax, order state machine, submit validation and holds, idempotency; Terraform cell module, cost validation | Frontend Lead: order endpoints (day 3) |
| **4** (9–10) | BE-4.01 – BE-4.03, BE-4.06 | PQ-4.02 | StockService with locking, reservations, adjustments, stock counts, concurrency and property tests; cell portability check for gate G3 | **Milestone M2**; DBMS Lead (joint concurrency test) |
| **5** (11–12) | BE-5.01 – BE-5.03 | — | Picking, packing, cancellation after picking, trips and dispatch | Frontend Lead: warehouse and dispatch endpoints |
| **6** (13–14) | BE-6.01 – BE-6.05 | — | Offline delivery sync batch, delivery outcomes and invoices, trip check-in, returns, field collections | Frontend Lead: sync contract by **day 2** (PWA work is the critical path) |
| **7** (15–16) | BE-7.01 – BE-7.06 | PQ-7.01 | Payments and verification, adjustments, statements, audit, discrepancies, dashboard, outbox relay and templates, onboarding; ops dashboards | **Milestone M3** |
| **8** (17–18) | BE-8.01 – BE-8.04 | — | Portal API with retailer scoping and tests | Frontend Lead: portal endpoints (day 3) |
| **9** (19–20) | BE-9.01 – BE-9.04 | PQ-9.01 – PQ-9.04 (PQ-9.02 with DBMS Lead) | Rate and plan limits, resilience, load-test fixes, security fixes, SLOs, runbooks; k6, production cell, pen test | **Gate G4, Milestone M4** |

## 4. Quality bars you are accountable for

| Bar | Target |
|---|---|
| Tenant isolation | Isolation suite (API + cookie/CSRF cross-host) blocking in CI from Sprint 1; zero failures |
| State machine | Every allowed and forbidden order transition has a test; transitions only through domain methods |
| Contract | No breaking change within `/api/v1` (openapi-diff gate); every error code and permission listed in the API doc |
| Idempotency | Retried creates and offline actions produce exactly one effect |
| Performance | p95 300 ms reads / 500 ms writes at 2× planned peak (k6, Sprint 9) |
| Security | OWASP ASVS Level 2; no open high/critical findings at G4 |
| Delivery pipeline | Every merge deploys to staging; production deploys roll back automatically on failed health checks |

## 5. Interfaces with other leads

| With | You provide | You need |
|---|---|---|
| Frontend Lead | OpenAPI changes by sprint day 3; MSW-ready examples; working endpoints on staging by sprint day 8; error codes and permission names | Early feedback on contract shape (contract review on day 2) |
| DBMS Lead | Entity/repository PRs for review; query patterns needed for each feature | Merged migrations by sprint day 3; reviewed locking, credit and reconciliation SQL |
| Platform Engineer | Priorities and review of infra/pipeline work | Staging always green; alerts routed to the right owner |
| QA Engineer | Testable builds on staging; API error catalogue for negative tests | Defect reports with request ids |

## 6. Risks you own

| Risk | Your mitigation |
|---|---|
| Session/cookie mistakes expose another tenant | Follow D12 exactly; cross-host cookie tests in the isolation suite; second CODEOWNER review |
| Offline sync edge cases (duplicates, ordering, conflicts) | Contract agreed with Frontend by day 2 of Sprint 6; idempotency + ordering tests; field test with drivers (PQ-6.01) |
| Pricing/scheme errors cost distributors money | Table-driven tests from PRD business rules; design-partner price lists in tests |
| Sprint 0 over-scope | Only the listed tasks; everything deferred in the plan stays deferred |
| SMS provider delay (gate G2) | `SmsSender` interface with a fake gateway; fallback provider first |

## 7. Your first five days

1. Read the documents in section 2; log gaps in doc 09 as `docs` issues.
2. Confirm or challenge this assignment by **day 3**.
3. Day 1–2: PQ-0.01 (repo, CODEOWNERS) and BE-0.01 (skeleton) so others can start; Platform Engineer starts PQ-0.02 (CI).
4. Day 3–4: BE-0.03, BE-0.04 on top of the DBMS Lead's roles and RLS helper.
5. Day 4: joint docs review; day 5: API version endpoint live on staging for the Frontend Lead.

## 8. Reporting

- Daily stand-up: progress, blockers.
- Lead sync (Monday/Thursday): sprint risk status, contract changes, pipeline health.
- End of each sprint: short note — endpoints delivered, contract changes, isolation suite status, open security items.
