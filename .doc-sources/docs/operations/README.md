| | |
|---|---|
| **Status** | Index |
| **Owner** | Platform / QA engineer |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Operations Documents

Everything needed to run, scale, observe, secure and launch the platform. Documents marked **template** or **draft** have not been executed against a running cell; their status block says what is and is not verified.

## 1. Documents in this folder

| Document | Purpose | Backlog | State |
|---|---|---|---|
| [Cost model](cost-model.md) | Monthly cost per scaling stage and per distributor; cost controls | n/a | Draft, estimates not validated |
| [Capacity report (template)](capacity-report-template.md) | Empty tables and formulas for the k6 results and sizing | PQ-9.01 | Template, no test run |
| [Production cell runbook](production-cell-runbook.md) | Provisioning order, DR scenarios, restore drill, evidence table | PQ-9.02, DB-9.03 | Draft, Terraform validated only |
| [SLOs and alerting](slos-and-alerting.md) | SLIs, SLOs, error budgets, burn-rate alert design, prerequisites | PQ-9.03 | Draft, rules unit-tested with promtool |
| [Runbooks](runbooks.md) | Ten incident runbooks that alerts link to | PQ-9.03 | Draft, not rehearsed |
| [On-call](on-call.md) | Roles, severities, rota template, communication and review templates | PQ-9.03 | Template |
| [Security review: ASVS 4.0.3 L2](security-review-asvs-l2.md) | Checklist by chapter, gaps found in code, pen-test scope and rules, vendor checklist | PQ-9.04, BE-9.03 | Desk review, unsigned; no pen test |
| [Go / no-go checklist (G4)](go-no-go-checklist.md) | Launch gate criteria with owner, evidence, status; blank decision record | PQ-9.05 | Draft, nothing verified |
| [Pilot tenant onboarding runbook](pilot-tenant-onboarding-runbook.md) | Creating and taking the first distributor live; hypercare; rollback | PQ-9.05 | Draft, not rehearsed |

## 2. Database runbooks (in the database folder)

| Document | Purpose |
|---|---|
| [Backup and restore](../../../database/runbooks/backup-restore.md) | Backups, PITR, restore procedure and drill, tenant freeze |
| [Connection budget](../../../database/runbooks/connection-budget.md) | Pool sizes versus `max_connections` per task count |
| [Partitioning](../../../database/runbooks/partitioning.md) | Ledger partitioning plan and trigger |
| [`partition_ledger.sql`](../../../database/runbooks/partition_ledger.sql) | Script that goes with the partitioning runbook |

## 3. Code and configuration these documents describe

| Path | Contents |
|---|---|
| [`loadtest/`](../../../loadtest/README.md) | k6 scripts (smoke, peak mix, 2x, soak, delivery sync burst), shared library, SMS sink tool, portal user seed |
| [`infra/terraform/cell/`](../../../infra/terraform/cell/README.md) | Production cell root module (network, storage, secrets, database via `cell-database`, ECS Fargate API, ALB, alarms) |
| [`infra/terraform/modules/cell-database/`](../../../infra/terraform/modules/cell-database) | Reusable database module (RDS, Multi-AZ, backups) |
| [`infra/observability/`](../../../infra/observability/README.md) | Prometheus rules (`slo-alerts.yml`, `inventory-alerts.yml`), rule unit tests, Grafana dashboards |

## 4. Reading order

| If you are | Read |
|---|---|
| Preparing the load test | loadtest README, capacity report template, connection budget |
| Building the production cell | Production cell runbook, Terraform cell README, backup and restore |
| On call | On-call, runbooks, SLOs and alerting |
| Reviewing security | Security review, then the go / no-go rows S1 to S10 |
| Deciding on launch | Go / no-go checklist, then everything it links as evidence |
| Onboarding the pilot distributor | Pilot tenant onboarding runbook |

## 5. Conventions

- Results, drill times, sign-offs and dates are filled only by the people who did the work; blank or `not yet executed` is a valid state.
- Alerts carry a `runbook_url` that points into [runbooks.md](runbooks.md) by section number; renumbering a section means updating `infra/observability/slo-alerts.yml` (and `inventory-alerts.yml`).
- Paths in the "state" column describe the repository on 2026-12-22; they go stale as the work proceeds.
