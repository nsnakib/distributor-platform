| | |
|---|---|
| **Status** | Draft. Nothing here has been executed: no production or staging cell exists yet |
| **Owner** | Platform engineer (with the Head of Engineering for DR decisions) |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Production Cell Runbook

Related: [`infra/terraform/cell`](../../../infra/terraform/cell/README.md) · [cell-database module](../../../infra/terraform/modules/cell-database/README.md) · [Backup and restore](../../../database/runbooks/backup-restore.md) · [Connection budget](../../../database/runbooks/connection-budget.md) · [Runbooks](runbooks.md) · [Go / no-go checklist](go-no-go-checklist.md)

## 1. Provisioning order

Everything is Terraform except the numbered manual steps, which run from the ops pipeline, not a laptop. Tick each step in the evidence table in section 5 only with a link to the pipeline run.

| # | Step | How | Verify |
|---|---|---|---|
| 1 | Global prerequisites: AWS account and organisation guardrails, state bucket with locking, ECR repository, ACM certificate for `*.<staff_domain>`, `*.<portal_domain>`, `<console_host>`, DNS zones | global control-plane stack (outside this repository today) | `aws acm describe-certificate` shows `ISSUED`; state bucket versioned |
| 2 | Build and push the API image, pinned by digest (arm64, matching `compute.tf`) | CI | image scan clean; digest recorded in the release record |
| 3 | `terraform apply` the `cell` root module (network, KMS, buckets, secret containers, paging topic, database, ECS service in the second pass: see note below) | pipeline, reviewed plan | plan reviewed by a second engineer; outputs captured |
| 4 | Confirm paging works: subscribe the on-call tool to the SNS topic, publish a test message | manual | page received by the primary on-call |
| 5 | Populate secret values in Secrets Manager (JWT key sets via the key tooling, OTP pepper, TOTP encryption key, SMS gateway URLs, DB role passwords). Never paste into tickets or chat | pipeline job with a break-glass role, two people | each secret has a current version; values not in logs |
| 6 | Database bootstrap: run `database/bootstrap/cell-roles.sql` then `cell-database.sql` as the RDS master user (secret `db_master_user_secret_arn`) from an ops-runner task in the `ops` security group; set role passwords from step 5 | one-off ECS task | `\du` shows `app`, `migrator`, `outbox_relay`, `maintenance`, `platform_console` with the limits in the connection budget |
| 7 | Flyway migrate as `migrator`; the after-migrate schema guards run | one-off ECS task | `SELECT cardinality(core.schema_guard_problems());` returns 0 |
| 8 | Scale the API to `api_min_count` (2) | `terraform apply` | both tasks pass `/actuator/health/readiness`, in different zones; ALB targets healthy |
| 9 | Create the first platform admin and enrol TOTP out of band (console) | manual, two people | admin can log in on the console host; TOTP mandatory |
| 10 | Create a smoke tenant via the platform console API ([pilot onboarding runbook](pilot-tenant-onboarding-runbook.md) steps 1 to 3), then run `loadtest/scripts/smoke.js` | manual + k6 | smoke passes; delete or close the tenant afterwards |
| 11 | Wire monitoring: Prometheus scrape of the API, load `infra/observability/slo-alerts.yml` and both dashboards, route alerts to paging ([SLOs](slos-and-alerting.md)) | manual until the stack exists | `promtool check rules` clean; each alert fires in a test (set a rule threshold to 0 for a minute) |
| 12 | Backups: confirm automated backups and a PITR window of 30 days on the instance; confirm the cross-region replication setting matches the decision for this cell; take the first restore drill (section 4) before any customer data | manual | `aws rds describe-db-instances` shows `BackupRetentionPeriod = 30`, deletion protection on |
| 13 | Load and security gates (PQ-9.01, PQ-9.04) on a staging cell built from the same module | see those documents | evidence linked in the go / no-go checklist |

Note on steps 3 to 8: a task definition that references a secret without a current version cannot start, and the module has no switch to create the service with zero tasks (`api_min_count` is validated to be at least 2). Plan a two-pass apply: first pass with `-target` on everything except `aws_ecs_service.api` and its autoscaling, then steps 5 to 7, then the full apply for step 8. This sequence is not yet rehearsed; rehearse it on staging and replace this note with the exact commands.

Open items before this runbook can be followed (see the module README "Known gaps"): S3 file store, a scrapeable metrics endpoint, mail credentials, forwarded-header handling.

## 2. Targets

| Item | Target | Source |
|---|---|---|
| Availability SLO | 99.5% monthly (MVP) | PRD section 7, architecture section 7 |
| Zone failure | RPO ~0, RTO under 5 minutes (Multi-AZ failover, 2+ API tasks in different zones) | architecture section 7 |
| Region failure | RPO 5 minutes, RTO 4 hours (restore in another region) | architecture section 7 |
| Data safety | PITR 30 days; RPO 5 minutes | PRD section 7 |
| Restore drill | Restore verified in under 1 hour; quarterly | `database/runbooks/backup-restore.md` |

Region-failure RPO of 5 minutes needs the cross-region backup replication, which is a GA target (`db_cross_region_backup_region`, default null). With it disabled, a region loss means the restore comes from backups that were in the lost region: **the 4 hour / 5 minute region target is not met until the replication is enabled and tested.** Decide this for the launch cell and record it in the go / no-go checklist.

## 3. Disaster recovery scenarios

| Scenario | Detect | First action | Recovery | Owner |
|---|---|---|---|---|
| One API task or zone lost | ALB unhealthy hosts, `api-running-tasks-low` alarm | Do nothing for a single task (ECS replaces it); check capacity in the other zone | ECS reschedules; if a zone is impaired, `desired_count` stays and Fargate places in the healthy zone | on-call |
| Database primary or zone failure | RDS event, connection errors, API readiness failing | Confirm Multi-AZ failover started (RDS events); do not restart the API | Automatic failover (under 5 min); API pools reconnect. Verify with [runbook: DB saturation / connection exhaustion](runbooks.md#2-db-saturation--connection-exhaustion) | on-call, DB lead |
| Bad deploy | burn-rate alerts after a release, circuit breaker | [runbook: failed deploy / rollback](runbooks.md#7-failed-deploy--rollback) | Roll back to the previous task definition revision; migrations are expand/contract so the old version runs | on-call |
| Data corruption or bad migration affecting one tenant | support report, reconciliation mismatch | Freeze the tenant's writes (see warning below), declare an incident | PITR to a new instance, extract the tenant by `tenant_id`, reviewed repair script (backup-restore step 4, single tenant) | DB lead, Head of Engineering |
| Data corruption affecting the cell | many tenants, schema guard failures | Scale API to 0 for the cell (planned maintenance page), declare an incident | PITR whole cell to a new instance, repoint the connection secret, restart (backup-restore step 4, whole cell) | Head of Engineering |
| Accidental deletion of the database | n/a: deletion protection is on, final snapshot is mandatory | Do not disable protection to "fix" things | Restore from the final snapshot or PITR | Head of Engineering |
| Region failure | provider status, total loss of the cell | Declare a major incident; confirm whether cross-region backups exist | Rebuild the cell in the second region from this module, restore the latest replicated backup, repoint the edge directory entry | Head of Engineering |
| Secret or key compromise | security report | [runbook: secret rotation](runbooks.md#10-certificate-and-secret-rotation) | rotate, revoke sessions (`logout-all` for affected users, signing key rollover) | security owner |

Warning on write freeze: `backup-restore.md` says to set `writes_frozen_until` on the tenant. The column exists (`core.tenants.writes_frozen_until`, exposed by the tenant directory) but no backend code reads it (searched `backend/src/main`); until enforcement exists, the effective freezes are: scaling the API to 0 for the cell; blocking the tenant's host at the edge; or setting the tenant's `status` to `SUSPENDED`, which makes `TenantResolutionFilter` refuse every request of that tenant with 403 `TENANT_SUSPENDED` (reads too, not only writes). The API contract has no endpoint to suspend (platform routes are login, list, get, create), so that is a reviewed SQL change by a platform engineer. Treat the write-only freeze as a gap.

## 4. Restore drill procedure

Quarterly, and once before launch (gate G4: "restore within RTO"). The local rehearsal (`database/scripts/restore_drill.sh`) already passed on 2026-12-16 (39 s, 1.4 GB, 100 synthetic tenants, local containers); it does not count as the production drill because it did not use RDS, KMS, the real network or the ops runner.

Checklist (the commands are in [backup-restore.md](../../../database/runbooks/backup-restore.md), "PITR restore"):

1. [ ] Announce the drill window; confirm nobody is running a deploy or load test.
2. [ ] Record the start time (T0) and a **marker**: insert a row (or note the latest order number) and record the UTC time T1.
3. [ ] After T1, make a destructive change the restore must undo (drop a scratch table created for the drill, or update a scratch row). Never touch real tenant data.
4. [ ] Restore to a NEW instance at time T1 (`restore-db-instance-to-point-in-time`), same parameter group and subnet group, in the production account. Record the instance name.
5. [ ] Wait until `available`; record time (T2).
6. [ ] Verify: `SELECT cardinality(core.schema_guard_problems());` is 0; run `database/scripts/verify_tenants.sql` (every tenant reconciles); the marker exists, the post-T1 change is absent.
7. [ ] Connect an API task (staging image, read-only smoke or `/api/v1/meta/version` plus one login on a smoke tenant) to the restored instance to prove the application starts against it. Record time (T3).
8. [ ] Practice the single-tenant extract: pick the smoke tenant, export its rows by `tenant_id`, diff with live.
9. [ ] Delete the restored instance (or stop it and set a deletion date); confirm no cost left running.
10. [ ] Compute the durations: `restore = T2 - T0`, `application ready = T3 - T0`. Pass when `T3 - T0` is under 1 hour and verification passed.
11. [ ] File the evidence below and create tickets for every deviation.

Evidence (leave blank until a drill is run; do not copy the local rehearsal here):

| Field | Value |
|---|---|
| Drill date (UTC) | not yet executed |
| Environment and account | not yet executed |
| Source instance, snapshot or PITR time T1 | not yet executed |
| Restored instance name | not yet executed |
| T0 start / T2 available / T3 application ready | not yet executed |
| Restore duration / application-ready duration | not yet executed |
| `schema_guard_problems` count | not yet executed |
| `verify_tenants.sql` result (tenants checked / failing) | not yet executed |
| Marker present / later change absent | not yet executed |
| Single-tenant extract rehearsed | not yet executed |
| Cleanup done (instance removed) | not yet executed |
| Deviations and tickets | not yet executed |
| Performed by / reviewed by | not yet executed |

## 5. Provisioning evidence

| Step (section 1) | Done on | By | Evidence (pipeline run, output) |
|---|---|---|---|
| 1 to 13 | not yet executed | | |

## 6. Cross-region copy (GA target)

`db_cross_region_backup_region` enables automated-backup replication to a second region in the same jurisdiction. Before turning it on for a cell, confirm the legal position from the residency gate (G3) and test the restore from the replicated copy as a separate drill (same checklist, source region differs). Not yet decided or tested.
