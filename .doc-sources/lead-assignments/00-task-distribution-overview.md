| | |
|---|---|
| **Status** | Issued |
| **From** | Development Team Lead |
| **To** | DBMS Lead, Backend Lead, Frontend Lead (copy: QA Engineer, Product Designer, Head of Engineering) |
| **Version** | 1.0 |
| **Date** | 2026-12-16 |

# Task Distribution Overview

> The engineering head's handoff package (`development-team-docs/`, documents 00–17) is the source of truth. This overview shows **who owns what** across the 163 backlog tasks and the rules for working across teams. Each lead has a separate assignment document with sprint-by-sprint tasks.

---

## 1. Team structure

```mermaid
flowchart TB
  tl[Development Team Lead<br/>delivery, priorities, cross-team decisions]
  db[DBMS Lead<br/>schema, RLS, ledgers, data jobs, DB ops]
  be[Backend Lead<br/>API, security, domain logic, CI/CD]
  fe[Frontend Lead<br/>web apps, PWA, design system]
  pe[Platform Engineer<br/>infra, pipelines, observability]
  qa[QA Engineer<br/>test strategy, UAT, regression]
  ds[Product Designer<br/>UI designs one sprint ahead]
  tl --> db
  tl --> be
  tl --> fe
  tl --> qa
  be --> pe
  fe -.works with.-> ds
```

| Role | Reports to | Owns |
|---|---|---|
| DBMS Lead | Team Lead | All `DB-*` tasks; data-heavy backend jobs (imports, reconciliation); database parts of operations |
| Backend Lead | Team Lead | All other `BE-*` tasks; API contract; CI/CD and infrastructure through the Platform Engineer |
| Frontend Lead | Team Lead | All `FE-*` tasks; frontend quality gates; field usability tests with QA |
| Platform Engineer | Backend Lead | Platform `PQ-*` tasks (repository, CI, environments, Terraform, observability) |
| QA Engineer | Team Lead | QA `PQ-*` tasks; test strategy; design-partner UAT |

## 2. Task ownership summary

| Area | DBMS Lead | Backend Lead | Frontend Lead | QA / Team Lead |
|---|---|---|---|---|
| Backlog `DB-*` (45) | **All** | Reviews | — | — |
| Backlog `BE-*` (52) | BE-2.04, BE-3.06, BE-4.04, BE-4.05 | **All others (48)** | Reviews API | — |
| Backlog `FE-*` (42) | — | Reviews API usage | **All** | — |
| Backlog `PQ-*` (24) | PQ-2.02, PQ-4.01, DB part of PQ-9.02 | PQ-0.01–0.04, 1.01, 1.02, 2.01, 3.01, 3.02, 4.02, 7.01, 9.01, 9.02, 9.03, 9.04 | PQ-5.01, PQ-6.01, PQ-8.01 | PQ-0.05, 2.03, 7.02, 9.05 |

## 3. Cross-team working rules

| Rule | Detail |
|---|---|
| **Schema first** | The DBMS Lead merges each sprint's migrations by **day 3** of the sprint. Backend builds entities and repositories on merged migrations only. |
| **Contract first** | The Backend Lead merges each sprint's OpenAPI changes by **day 3**. Frontend builds against MSW mocks generated from the spec until endpoints are live. |
| **No silent breaking changes** | After day 5 of a sprint, schema or API contract changes need the Team Lead's approval and a note in the team channel. |
| **Cross-review** | Migrations: DBMS Lead + Backend Lead (2 approvals, D11). Repository/query code: Backend Lead + DBMS Lead. Auth, tenancy, stock and receivables code: 2 CODEOWNER approvals. |
| **Design ahead** | The Product Designer delivers screens for sprint N+1 by the end of sprint N; the Frontend Lead signs them off. |
| **Definition of done** | As in Engineering Standards (doc 06) and Contributing Guide (doc 07). No task is done until it is deployed to staging. |
| **Escalation** | Blocked for more than 4 working hours → raise in the team channel and tag the Team Lead. Requirement questions → Product Owner. Decision conflicts → Decision Record (doc 03) wins; gaps go to the Head of Engineering. |

## 4. Meetings

| Meeting | When | Who |
|---|---|---|
| Daily stand-up | Every day, 15 min | Whole team |
| Lead sync | Monday and Thursday, 30 min | Team Lead + three leads (+ QA) |
| Contract review | Sprint day 2, 45 min | Backend, DBMS and Frontend Leads |
| Sprint planning / demo / retro | Sprint start / end | Whole team; demo with the design partner |

## 5. Milestones every lead works toward

| Milestone | End of week | What must be true |
|---|---|---|
| M0 Foundations | 2 | Local + staging running, CI gates live, docs reviewed |
| M1 Secure foundation | 4 | Auth, roles, tenant isolation proven |
| M2 Order to stock | 10 | Orders reserve stock correctly under concurrency |
| M3 Order to cash | 16 | Full workflow end to end on staging |
| M4 Production launch | 20 (committed 24) | Load, security and restore tests passed |

## 6. First week (all leads)

1. Read the handoff package in the order given by `00_Start_Here_Reading_Guide.pdf`.
2. Pass the 12-question self-check with the Team Lead.
3. Review your assignment document and confirm, or raise concerns, by **day 3**.
4. Joint review of docs 08 (Database), 09 (API) and 10 (UX) on **day 4**; log every gap as an issue labelled `docs`.
5. Start Sprint 0 tasks.
