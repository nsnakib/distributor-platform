| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Full-stack / Platform Engineer |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Platform and QA Backlog

> Issue-ready backlog. Each item becomes one GitHub issue when the repository is created (title = ID + text; labels: `platform`, `sprint-N`). IDs read `PQ-<sprint>.<n>` and line up with the [Project Plan](../project-plan.md). Decisions referenced as Dxx are in the [decision record](../../reviews/2026-12-15-cto-review-resolution.md).

## Sprint 0 — Foundations

- [ ] **PQ-0.01** Repository, branch protection, CODEOWNERS (auth, tenancy, RLS, migrations, stock, receivables), PR template with security checklist, Conventional Commits.
- [ ] **PQ-0.02** CI core gates: build, tests, format, lint, type check, CodeQL, secret scan, dependency review.
- [ ] **PQ-0.03** Container images; staging environment with simple deploy on merge.
- [ ] **PQ-0.04** Makefile commands (up, api, web, test, seed, client); README and CONTRIBUTING.
- [ ] **PQ-0.05** QA: test strategy and test data plan agreed; design-partner UAT plan.

## Sprint 1 — Identity, tenancy, sessions

- [ ] **PQ-1.01** Isolation suite wired into CI as a blocking gate.
- [ ] **PQ-1.02** Security tests for tokens, cookies, CSRF and OTP abuse in CI.

## Sprint 2 — Master data and imports

- [ ] **PQ-2.01** Observability baseline: metrics, JSON logs shipping, traces, Sentry (API and web).
- [ ] **PQ-2.02** Seed 100 synthetic tenants on staging.
- [ ] **PQ-2.03** QA: import validation test pack using design-partner data.

## Sprint 3 — Pricing, orders, receivables core

- [ ] **PQ-3.01** Terraform `cell` module (network, containers, database, storage, secrets); staging rebuilt from it.
- [ ] **PQ-3.02** AWS Pricing Calculator validation of the cost model.

## Sprint 4 — Inventory ledger

- [ ] **PQ-4.01** Reconciliation and reservation dashboards; alert on mismatch.
- [ ] **PQ-4.02** Residency decision gate (G3) support: portability check of the cell module.

## Sprint 5 — Warehouse and dispatch

- [ ] **PQ-5.01** QA: tablet picking usability test with warehouse staff of the design partner.

## Sprint 6 — Delivery (offline) and returns

- [ ] **PQ-6.01** Playwright offline/throttled profiles in CI; field test of delivery PWA with the design partner's drivers.

## Sprint 7 — Receivables, control, onboarding

- [ ] **PQ-7.01** Outbox, SMS spend and sync-backlog dashboards and alerts.
- [ ] **PQ-7.02** QA: end-to-end order-to-cash regression pack.

## Sprint 8 — Retailer portal

- [ ] **PQ-8.01** Lighthouse CI budgets for portal; real-device testing on low-end Android.

## Sprint 9 — Hardening and launch

- [ ] **PQ-9.01** k6 load at peak and 2×, 4-hour soak; capacity report.
- [ ] **PQ-9.02** Production cell from Terraform; backups, PITR, restore drill.
- [ ] **PQ-9.03** SLOs, burn-rate alerts, runbooks, on-call rota.
- [ ] **PQ-9.04** Security review (ASVS L2), external penetration test, scans clean.
- [ ] **PQ-9.05** Go / no-go checklist (G4); tenant onboarding runbook for the pilot.

## Definition of done

- Infrastructure changes via Terraform with review; no manual changes in production.
- Every new alert has an owner and runbook; dashboards linked from runbooks.
- Test packs versioned in the repository and run in CI where possible.
