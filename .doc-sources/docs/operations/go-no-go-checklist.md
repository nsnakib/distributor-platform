| | |
|---|---|
| **Status** | Draft checklist. **No line has been executed or signed.** Every status below is the state found on 2026-12-22 by reading the repository, not a test result |
| **Owner** | Head of Engineering and Product owner (decision makers, gate G4); Platform / QA engineer (evidence) |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Go / No-Go Checklist (Gate G4, PQ-9.05)

> Gate G4 is decided at the end of Sprint 9 by the Head of Engineering and the Product owner ([project plan](../planning/project-plan.md), section 3). The plan's exit criterion is: **targets met at 2x peak; no open high/critical findings; restore within RTO; go / no-go signed.** If the gate fails, the plan says: use the buffer weeks and launch on the committed date.

Related: [Capacity report template](capacity-report-template.md) · [Security review](security-review-asvs-l2.md) · [Production cell runbook](production-cell-runbook.md) · [SLOs and alerting](slos-and-alerting.md) · [Runbooks](runbooks.md) · [On-call](on-call.md) · [Pilot onboarding](pilot-tenant-onboarding-runbook.md)

## 1. How to use this document

- One row per criterion. **Status** is one of: `Open` (nothing done or evidence missing), `Drafted` (document or code exists, not verified against a running system), `Verified` (evidence linked, reviewer named). Nothing is `Verified` today.
- A row becomes `Verified` only when the **Evidence** cell links a stored artifact (report, dashboard export, ticket, recording) and the **Verified by** cell names a person and a date. Do not write a date for work that has not happened.
- **Blocking** rows (B) must be `Verified` for a GO. Non-blocking rows (N) may be accepted open with a written risk acceptance in section 5, signed by both decision makers.
- Owners are roles (the people are not named in the repository): fill in names at the Sprint 9 kickoff.

## 2. Gate criteria

### 2.1 Performance and capacity (PQ-9.01, BE-9.02, DB-9.01, DB-9.02)

| # | Criterion | B/N | Owner (role) | Evidence to attach | Status | Notes |
|---|---|---|---|---|---|---|
| P1 | Peak-load run meets thresholds: p95 under 300 ms (reads), under 500 ms (writes), error rate under 0.1%, no dropped iterations | B | Platform / QA | Filled [capacity report](capacity-report-template.md) section for the peak run, k6 summary export, dashboard screenshots | Open | k6 scripts written (`loadtest/`), never executed; k6 is not installed in the workspace |
| P2 | **2x peak** run meets the same thresholds (the plan's exit criterion) | B | Platform / QA | Capacity report, 2x run | Open | Peak definition is derived (100,000 orders a day, 15% in the busiest hour); confirm with the Product owner before the run |
| P3 | 4-hour soak: no memory growth trend, no connection leak, no latency drift, outbox does not accumulate | B | Platform / QA | Capacity report, soak section; Hikari, heap and outbox panels | Open | Not executed |
| P4 | Delivery sync burst (many drivers syncing at once, then a replay) is correct and within the proposed limit | N | Platform / QA | Capacity report, burst section | Open | The 2 s p95 threshold is a proposal of this repository, not from the PRD; agree it or drop it |
| P5 | Top-20 queries by total time under load reviewed; fixes merged; no sequential scan on a ledger table | B | Backend + DB owner | `pg_stat_statements` export with review notes, ticket list (DB-9.01) | Open | Needs P1 or P2 run data; `pg_stat_statements` availability on the production cell not confirmed |
| P6 | Connection budget holds at the production task count (API tasks x pool size plus jobs below database `max_connections`; `statement_timeout` and `idle_in_transaction_session_timeout` set for `app`) | B | DB owner | Output of the `connection_budget` Terraform check, `SHOW` output from the cell, [connection budget](../../../database/runbooks/connection-budget.md) | Drafted | The cell module has a `check` block; the runbook assumes 4 API instances, the cost model assumes 2-3 tasks. Pick one number |
| P7 | Fixes for every load-test finding closed (BE-9.02) | B | Backend | Ticket list | Open | Nothing found yet because nothing was run |

### 2.2 Security (PQ-9.04, BE-9.03)

| # | Criterion | B/N | Owner (role) | Evidence to attach | Status | Notes |
|---|---|---|---|---|---|---|
| S1 | ASVS 4.0.3 Level 2 review completed and signed | B | Security lead (or Head of Engineering) | [Security review](security-review-asvs-l2.md) section 7 signed | Drafted | Desk review of the code only; 2 items "not yet verified" and the whole document unsigned |
| S2 | No open **High** or **Critical** finding (internal review, scans and pen test) | B | Head of Engineering | Findings register with status | Open | The review lists 18 gaps. Rated High at the first triage: **G2** (rate limiter behind the ALB), **G4** (no scanning or CI), **G17** (edge not built; High if ALB exposed). All three are open |
| S3 | External penetration test executed, report received, findings fixed and retested | B (recommended by the plan; if skipped, a signed risk acceptance is needed in section 5) | Head of Engineering | Vendor report, retest letter | Open | Scope, rules of engagement and vendor checklist are drafted (review section 5); no vendor engaged |
| S4 | Dependency, container image and secret scans are clean (no High or Critical unresolved) | B | Platform | Scan reports from CI | Open | There is no CI and no scanner configured (review G4); the workspace is not a git repository |
| S5 | Cross-tenant isolation suite green on the release build, including cookie and CSRF cases | B | Backend | CI run link | Drafted | The suite exists in the backend tests; no CI run exists to link |
| S6 | Edge in place: WAF and CDN, ALB reachable only from the edge, edge overwrites `Host`, forged-Host test refused | B | Platform | Test log, Terraform plan of the edge | Open | Review G17. The cell module has the ingress variables only |
| S7 | Rate limiting works per client behind the load balancer (forwarded-header strategy or edge-supplied IP) | B | Backend + Platform | Test with two clients through one proxy | Open | Review G2 |
| S8 | No default credentials start in production (fail fast when `DB_PASSWORD` or the console password is missing) | B | Backend | Test or startup log | Open | Review G10 |
| S9 | Secrets in Secrets Manager, rotated once as a drill; rotation runbook tested | N | Platform | Drill record | Open | [Runbook section 10](runbooks.md#10-certificate-and-secret-rotation) is untested |
| S10 | Residual accepted risks recorded (G7 session lifetimes, G9 SMS-code login) with signatures | B | Product owner + Head of Engineering | Section 5 of this document | Open | Both are accepted designs (ADR 0015, D2, D46) but no signed acceptance exists |

### 2.3 Reliability, observability and operations (PQ-9.02, PQ-9.03, DB-9.03, DB-9.04)

| # | Criterion | B/N | Owner (role) | Evidence to attach | Status | Notes |
|---|---|---|---|---|---|---|
| O1 | Production cell built from Terraform (no console changes), Multi-AZ database, PITR, 30-day encrypted backups | B | Platform | `terraform plan` and `apply` logs, [provisioning evidence table](production-cell-runbook.md#5-provisioning-evidence) | Drafted | Root module `infra/terraform/cell` passes `terraform validate` only; never planned or applied; remote state backend not configured |
| O2 | **Restore drill within RTO** (the plan's exit criterion): restore verified in under 1 hour, evidence recorded | B | DB owner + Platform | [Restore drill evidence table](production-cell-runbook.md#4-restore-drill-procedure) filled | Open | The local drill of 2026-12-16 (39 s on a small dataset) does not count: it was not on the production cell |
| O3 | Region-failure position decided: cross-region backup replication enabled and tested, or the 4 h / 5 min region target formally relaxed for launch | B | Head of Engineering | Decision record | Open | `db_cross_region_backup_region` defaults to null (GA target); the architecture states RPO 5 min / RTO 4 h for region loss |
| O4 | Metrics are scrapeable and latency histograms exist (otherwise no SLO alert can fire) | B | Backend + Platform | Prometheus targets page, `http_server_requests_seconds_bucket` query | Open | `/actuator/prometheus` is denied by `SecurityConfig`; no histogram configuration (review G5, [SLO doc section 6](slos-and-alerting.md)) |
| O5 | SLOs defined, dashboard imported, burn-rate alerts loaded and routed to a real pager | B | Platform | Dashboard link, alert test fire screenshot | Drafted | `slo-alerts.yml` passes `promtool check` and unit tests; not loaded into a Prometheus; routing and pager not configured |
| O6 | A synthetic alert test per severity reaches the on-call person | B | Platform | Pager log | Open | Not executed |
| O7 | Runbooks reviewed by someone other than the author; at least runbooks 1, 2, 3, 7 rehearsed on staging | B | Platform + Backend | Rehearsal notes | Open | [Runbooks](runbooks.md) are written from code; commands marked untested |
| O8 | On-call rota filled with named people, escalation contacts and tools, handover done | B | Head of Engineering | Filled [on-call](on-call.md) sections 4 and 8 | Open | Template only; the team size may not support 24x7 (see on-call principles) |
| O9 | Rollback tested: a failed deploy rolls back automatically (circuit breaker) and a bad migration plan exists | B | Platform | Staging rehearsal of runbook 7 | Open | Circuit breaker configured in Terraform, never exercised |
| O10 | Object storage adapter (S3) in use so imports, exports and proofs survive task restarts | B | Backend | Staging test: import, restart task, download error report | Open | Only `LocalFileStore` exists (review G12) |
| O11 | Production runs with background jobs executed exactly once (ShedLock verified with 2+ tasks) and worker mode decision made | B | Backend | Two-task staging log | Open | No separate worker mode exists; `worker_count` is 0 in Terraform |
| O12 | Tenant containment possible: write freeze enforced, or runbook changed | N | Backend | Test | Open | `writes_frozen_until` is never read (review G13). A suspended tenant is refused entirely with 403 `TENANT_SUSPENDED`, but nothing in the API sets it |
| O13 | Ledger partition plan and the 50 M row trigger alert understood | N | DB owner | [Partitioning runbook](../../../database/runbooks/partitioning.md) reviewed | Drafted | Document exists |
| O14 | Cost per distributor measured against the [cost model](cost-model.md) and a budget alert set | N | Head of Engineering | Billing export, budget alert | Open | Cost model figures are estimates, not validated |

### 2.4 Product, frontend and launch readiness

| # | Criterion | B/N | Owner (role) | Evidence to attach | Status | Notes |
|---|---|---|---|---|---|---|
| F1 | Accessibility audit done (keyboard, screen-reader spot checks); blocking issues fixed; all UX states reviewed (FE-9.01) | B | Frontend | Audit report | Open | Not in this deliverable's scope; status unknown from this workspace |
| F2 | CSP and security headers on the web apps; Lighthouse CI thresholds met; RUM for Web Vitals (FE-9.02) | B | Frontend + Platform | Lighthouse CI run, header scan | Open | API response headers exist (with a test); web-app headers and Lighthouse CI are not verified here |
| F3 | Device matrix passed: low-end Android, iOS Safari, tablet, desktop browsers (FE-9.03) | B | Frontend / QA | Matrix with results | Open | Not executed |
| F4 | Residency decision (G3) made and the launch cell is in the chosen place | B | Product owner + legal | Decision record | Open | The decision was due at end of Sprint 4. This workspace does not show it as recorded; the Terraform cell targets AWS and the cost model assumes ap-south-1 |
| F5 | SMS provider contract, sender id, spend caps and failover tested with real providers | B | Product owner + Platform | Test log from staging with real numbers | Open | Only local sink adapters have been exercised |
| F6 | E-mail provider configured (SMTP authentication and TLS) and deliverability checked (SPF, DKIM, DMARC) | B | Platform | Test mail headers | Open | Mail settings map host and port only (review G3) |
| F7 | Pilot tenant onboarding rehearsed on staging with synthetic data, then the real data import dry-run passes | B | Product owner + Platform | [Pilot runbook](pilot-tenant-onboarding-runbook.md) rehearsal notes | Open | Runbook drafted; not rehearsed |
| F8 | Design partner agreement: go-live date, hypercare hours, success measures, rollback acceptance | B | Product owner | Signed note | Open | Not in the repository |
| F9 | Support process: contact channel, triage rules, status page, templates | B | Product owner + Head of Engineering | Link to the channel and status page | Open | Templates exist in [on-call](on-call.md) section 6; no channel or status page exists |
| F10 | Legal and privacy: terms, privacy notice, data processing terms, retention statement, data export promise on exit | B | Product owner + legal | Documents | Open | Not in the repository |
| F11 | Feature flags that finished rolling out removed (BE-9.04); internal API docs published | N | Backend | Pull request | Open | Backlog item |
| F12 | Seeded or synthetic data does not exist on the production cell; platform admin accounts have TOTP and named owners | B | Platform | Query output, account list | Open | Two different synthetic seeders exist (see section 4) |

## 3. Decision summary (fill at the meeting)

| Count on 2026-12-22 | Total | Blocking | Non-blocking |
|---|---|---|---|
| Rows | 43 | 37 | 6 |
| Verified | 0 | 0 | 0 |
| Drafted (document or code exists, nothing verified) | 6 | 5 | 1 |
| Open | 37 | 32 | 5 |

Recount at the meeting from the Status columns; the counts above go stale as soon as a row changes.

**Current position (2026-12-22):** on the evidence in the repository the answer would be **NO-GO**: no load, restore, scan, penetration-test, alert-routing or rehearsal evidence exists, because none of that work has been executed. This is the expected state at this point of the plan, not a verdict on the product.

## 4. Known blockers and contradictions to resolve before the meeting

| # | Item | Why it blocks |
|---|---|---|
| 1 | `/actuator/prometheus` is denied and no latency histogram is configured | No SLI data, so none of the latency or burn-rate alerts can fire; the load test also cannot be read from the dashboards |
| 2 | Rate limiter is in-process and keyed on the TCP peer | Behind the ALB all users share one limit; during a load test, 429 responses from login limits can corrupt results (use `AUTH_MODE` and the notes in `loadtest/README.md`) |
| 3 | No S3 file store, no worker mode | Imports and exports fail across task restarts; scale-out is limited |
| 4 | No CI, no scanners, workspace is not a git repository | Scans cannot be "clean" without being run; branch protection and CODEOWNERS (PQ-0.01, PQ-0.02) do not exist |
| 5 | Region-failure target needs cross-region replication, which is off by default | The documented RPO and RTO for region loss are not achievable as configured |
| 6 | ADR 0003 and the architecture promise a Hibernate tenant filter that does not exist | Documents must match the code or the filter must be built (review G1) |
| 7 | Two synthetic-data seeders disagree: the database seed creates `synth-NNN` tenants with a non-loginable owner (`$argon2id$synthetic`) and retailer portal users; the API seeder creates `synthetic-NNN` with a loginable owner and no portal users | Load-test data must be chosen deliberately (see `loadtest/README.md` and `loadtest/seed/portal-users.sql`) |
| 8 | Capacity assumptions differ: cost model 2-3 API tasks and about 2 vCPU / 8 GB database; connection budget runbook 4 API instances; Terraform default `db.r7g.large` (16 GiB) | The capacity report has to state which sizing was tested |
| 9 | `database/README.md` says migrations V1 to V19; V20 to V22 exist | Documentation drift only; fix before handover |

## 5. Risk acceptances (blank)

Use this table for any non-blocking row left open, any blocking row relaxed, and the accepted designs (S10). An entry without both signatures is not an acceptance.

| Row | Risk | Compensating control | Review date | Head of Engineering | Product owner |
|---|---|---|---|---|---|
| | | | | | |

## 6. Decision record (blank)

| Field | Value |
|---|---|
| Meeting date | not yet held |
| Attendees | |
| Evidence pack location | |
| Blocking rows not Verified | |
| Decision | GO / NO-GO / GO WITH CONDITIONS (strike two) |
| Conditions and owners (if any) | |
| Launch date (committed) | |
| If NO-GO: use of buffer weeks, re-review date | |

| Role | Name | Signature | Date |
|---|---|---|---|
| Head of Engineering | | | |
| Product owner | | | |

No signature, name or date is entered by this document. They are filled by the people named, at the meeting.
