| | |
|---|---|
| **Status** | Draft. Written from the code and schema; no procedure has been rehearsed against a running cell |
| **Owner** | Platform engineer |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Operations Runbooks

Related: [SLOs and alerting](slos-and-alerting.md) · [On-call](on-call.md) · [Production cell runbook](production-cell-runbook.md) · [Backup and restore](../../../database/runbooks/backup-restore.md) · [Connection budget](../../../database/runbooks/connection-budget.md)

Each section: **symptom, impact, diagnosis, mitigation, escalation**. Alerts link here through `runbook_url`. Severity levels (SEV1 to SEV4) are defined in [on-call.md](on-call.md#3-severity-levels). Commands marked "untested" have not been run against a live cell.

## 0. Conventions

| Topic | Rule |
|---|---|
| Placeholders | `<cell>` = cell id (for example `ap-south-1-c1`), `<tenant-id>` = UUID, `<slug>` = tenant subdomain |
| Running SQL | From an ops-runner task in the `ops` security group (`ecs run-task`, outputs `ops_security_group_id`). Read-only diagnosis as `migrator` (table owner, RLS not forced for the owner) or as `outbox_relay` for outbox tables. As `app`, tenant tables read as empty unless you run `SELECT set_config('app.tenant_id', '<tenant-id>', true);` inside the same transaction. The reconciliation functions need that setting too. Never run writes in production without a second engineer watching |
| Logs | CloudWatch log group `/cell/<cell>/api` (JSON, fields `trace_id`, `request_id`, `tenant_id`); search by `request_id` from the error body |
| Dashboards | SLO overview and inventory dashboards ([observability README](../../../infra/observability/README.md)); RDS Performance Insights |
| Deploy state | `aws ecs describe-services --cluster <cell> --services api` |
| Evidence | Every action during an incident goes in the incident channel with a UTC time; the incident commander keeps the timeline ([on-call.md](on-call.md#6-communication-templates)) |
| Before you change anything | Note the current state (task definition revision, desired count, parameter values) so you can undo |

Known gaps that make several diagnosis steps below manual today: no outbox/SMS/sync/job metrics (SLO document section 6), no S3 file store, metrics endpoint not scrapeable, client IP not forwarded. Where a step depends on one of these it says so.

## 1. API high error rate / latency

**Alerts:** `SloAvailabilityBurn14/6/3/1`, `SloReadLatencyBurn*`, `SloWriteLatencyBurn*`, `ApiTargetDown`, `ApiLessThanTwoInstances`, `ApiMetricsAbsent`, `JvmHeapHigh`, CloudWatch ALB 5xx and unhealthy targets.

| | |
|---|---|
| **Symptom** | 5xx responses, requests slower than 300 ms (reads) or 500 ms (writes), unhealthy targets, users report errors or spinners |
| **Impact** | Staff cannot take or approve orders, warehouse cannot pick, drivers cannot sync, retailers cannot order. Budget burn at 14.4x means about 2% of the monthly budget per hour |

**Diagnosis**
1. Scope it on the SLO dashboard: all routes or a few (5xx by route), one instance or all, one tenant or all (tenant label is missing: use logs), started when (compare with the last deploy time).
2. Recent change? `aws ecs describe-services` events and deployments; if a deploy started within the last hour go to [section 7](#7-failed-deploy--rollback).
3. Task health: running vs desired count, restarts (`aws ecs list-tasks --desired-status STOPPED`, stopped reason), heap (`JvmHeapHigh`), CPU. Out-of-memory exits show as `ExitOnOutOfMemoryError` stopped reasons.
4. Dependencies: database (section 2: Hikari pending, RDS CPU and connections), SMS gateways (section 4; OTP requests call the gateway inside the request), mail.
5. Logs: filter `level=ERROR` for the window, group by exception class and `uri`. Take one `request_id` from an affected response and follow it.
6. Traffic shape: a sudden rise in requests or in 429s (rate limiting) means load, a bot or a retry storm; a client bug often shows as the same route repeating.
7. Slow queries: RDS Performance Insights top SQL; `database/perf/top_statements.sql` against `pg_stat_statements`.

**Mitigation** (least invasive first)
- Bad deploy: roll back ([section 7](#7-failed-deploy--rollback)).
- Capacity: raise desired count within the connection budget (`api_max_count x 10` must stay within the `app` role limit of 120; `aws ecs update-service --desired-count N`); autoscaling reacts at 60% CPU but its scale-out cooldown is 60 s.
- One unhealthy task: stop it (`aws ecs stop-task`); the service replaces it.
- Runaway tenant or route: block the route or tenant at the edge (WAF rule) rather than restarting the API. A tenant is limited to 6,000 requests per minute by the in-process limiter, per instance.
- Heap exhaustion: restart the affected task, then find the cause (export or import of a very large file runs in-process).
- Database cause: [section 2](#2-db-saturation--connection-exhaustion).

**Escalation:** SEV2 if the SLO tier 1 or 2 page fires and mitigation is not working after 15 minutes; SEV1 if the cell is down for all tenants. Engage the backend lead for code defects and the database lead for query problems. Notify the product owner if customers are affected for more than 30 minutes.

## 2. DB saturation / connection exhaustion

**Alerts:** `HikariPoolSaturated`, `HikariAcquireTimeouts`, RDS CPU above 80%, connections above 80% of `max_connections`, freeable memory, read/write latency, disk queue, free storage.

| | |
|---|---|
| **Symptom** | API errors mentioning connection acquisition timeout (3 s), rising latency on every route, `statement_timeout` (5 s) or `lock_timeout` (3 s) errors, RDS CPU or connections high |
| **Impact** | Whole cell slows or fails; all tenants affected. Writes fail first |

**Diagnosis** (as `migrator` from the ops runner)
```sql
-- connections by role and state
SELECT usename, state, count(*) FROM pg_stat_activity GROUP BY 1, 2 ORDER BY 3 DESC;
-- long or idle-in-transaction sessions (idle_in_transaction_session_timeout is 30 s for app)
SELECT pid, usename, state, now() - xact_start AS xact_age, now() - state_change AS in_state, left(query, 120) AS q
  FROM pg_stat_activity WHERE state <> 'idle' AND pid <> pg_backend_pid() ORDER BY xact_start NULLS LAST LIMIT 30;
-- who blocks whom
SELECT blocked.pid AS blocked, blocking.pid AS blocking, left(blocking_q.query, 120) AS blocking_query
  FROM pg_stat_activity blocked
  JOIN LATERAL unnest(pg_blocking_pids(blocked.pid)) AS b(pid) ON true
  JOIN pg_stat_activity blocking ON blocking.pid = b.pid
  JOIN pg_stat_activity blocking_q ON blocking_q.pid = blocking.pid
 WHERE blocked.wait_event_type = 'Lock';
-- top statements by total time (pg_stat_statements)
SELECT calls, round(total_exec_time) AS total_ms, round(mean_exec_time::numeric, 1) AS mean_ms, left(query, 100) AS q
  FROM pg_stat_statements ORDER BY total_exec_time DESC LIMIT 15;
```
- Budget check: `tasks x DB_POOL_SIZE (10)` plus workers, relay, maintenance, migrator, console must stay within 80% of `max_connections` (160 of 200 at launch). More tasks than the budget allows cause exhaustion, especially after autoscale-out (the `check` block in `infra/terraform/cell/compute.tf` guards the configured maximum).
- Compare with the last deploy and with the nightly jobs (reconciliation at 03:00 UTC, auth cleanup at 02:30 UTC, outbox relay every 5 s).

**Mitigation**
- Do not raise pool sizes to absorb latency (connection-budget rule); it makes saturation worse.
- Kill a runaway statement: `SELECT pg_cancel_backend(<pid>);` then `pg_terminate_backend` if needed (document the pid and query in the incident log).
- Scale the API **down** if the cause is too many connections from too many tasks; scale up only if connections are free and CPU is the limit.
- A single bad query after a deploy: roll back ([section 7](#7-failed-deploy--rollback)).
- RDS CPU or IOPS limit: scale the instance class (a short Multi-AZ failover; plan it), or move reports to a read replica (stage 2).
- Storage low: storage autoscaling should grow it (max set in the module); if blocked by the maximum, raise `db_max_allocated_storage_gb` in Terraform.
- Add PgBouncer (transaction mode) when the budget cannot hold the required task count (design note in the connection-budget runbook); not provisioned today.

**Escalation:** SEV2 on any page from this section; SEV1 if the database is unavailable. Call the database lead. If RDS is failing over, follow the DR table in the [production cell runbook](production-cell-runbook.md#3-disaster-recovery-scenarios).

## 3. Outbox backlog and dead letters

**Alerts:** `OutboxDeadLetters` (ticket), `OutboxDeadLettersBurst` (page). No backlog metric exists yet: check the SQL.

| | |
|---|---|
| **Symptom** | Notifications, in-app messages, dispatch SMS or e-mails not appearing; dead-letter counter rising; log line "Outbox event ... is a dead letter after 8 attempts" |
| **Impact** | Side effects of business events are delayed or lost (notifications, dispatch SMS to retailers, e-mail). Orders, stock and receivables are unaffected: the outbox is written in the same transaction as the business change |

**How it works:** `OutboxRelayJob` runs every 5 s under a ShedLock lock (`core.shedlock`, name `outbox-relay`), one tenant at a time, 100 events per pass with `FOR UPDATE SKIP LOCKED`. Failures back off `30 s << attempts` up to 1 h and stop at 8 attempts (dead letter). E-mail notifications and SMS messages have their own retry state (`core.notifications`: FAILED after 5 attempts; `core.sms_messages`: PENDING, SENT, FAILED).

**Diagnosis** (as `outbox_relay`, which can read `core.outbox_events` across tenants)
```sql
SELECT count(*) FILTER (WHERE published_at IS NULL AND attempts < 8)  AS pending,
       count(*) FILTER (WHERE published_at IS NULL AND attempts >= 8) AS dead,
       min(created_at) FILTER (WHERE published_at IS NULL AND attempts < 8) AS oldest_pending
  FROM core.outbox_events;
SELECT tenant_id, event_type, count(*), max(attempts) AS max_attempts, max(last_error) AS sample_error
  FROM core.outbox_events WHERE published_at IS NULL GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 20;
```
As `migrator` for the delivery channels:
```sql
SELECT status, count(*), min(created_at) FROM core.sms_messages GROUP BY 1;
SELECT channel, status, count(*), max(last_error) FROM core.notifications WHERE status IN ('PENDING','FAILED') GROUP BY 1, 2;
SELECT name, lock_until, locked_at, locked_by FROM core.shedlock WHERE name = 'outbox-relay';
```
- Lock held with `locked_by` an instance that no longer exists and `lock_until` in the future: the relay is blocked until `lockAtMostFor` (5 minutes) expires.
- All events of one `event_type` failing: a code or template defect in that fan-out (check the log with the event id), or a provider failure ([section 4](#4-sms--e-mail-provider-failure-failover)).
- Everything failing: database trouble ([section 2](#2-db-saturation--connection-exhaustion)) or the scheduler not running (app up but jobs dead: check logs for the job name `outbox-relay`).

**Mitigation**
- Fix the cause first (provider, bug, database), then let the relay drain: it retries by itself while `attempts < 8`.
- Dead letters: after the cause is fixed, reset them so they run again (as `outbox_relay`, which has UPDATE on this table; do a small batch first and watch for duplicate notifications, because idempotency of the fan-out per event id has not been verified for this runbook):
  ```sql
  UPDATE core.outbox_events SET attempts = 0, available_at = now(), last_error = NULL
   WHERE published_at IS NULL AND attempts >= 8 AND event_type = '<type>' AND tenant_id = '<tenant-id>';
  ```
- Dispatch SMS that must not be sent late (for example yesterday's trip): mark them FAILED deliberately rather than sending (`core.sms_messages`, as `migrator`, with a note in the incident).
- If the relay is stuck on a stale lock, wait for expiry; do not delete the lock row unless the incident commander agrees.

**Escalation:** ticket severity for a few dead letters; SEV3 for a backlog older than 1 hour; SEV2 if no event is published for 30 minutes in a cell with traffic. Backend lead owns fan-out defects.

## 4. SMS / e-mail provider failure (failover)

**Alerts:** none exist for this today (no SMS metric); symptoms arrive as `SloAvailability*` from 503 `SMS_DELIVERY_FAILED` on OTP requests, or as support reports.

| | |
|---|---|
| **Symptom** | Retailers or phone-login staff cannot get a login code; OTP request returns 503; log lines "Primary SMS gateway failed, trying fallback" or "Both SMS gateways failed"; invitations or notification e-mails not received |
| **Impact** | OTP login is blocked for retailers and phone-login staff (staff with e-mail and password still work); dispatch SMS and e-mail notifications delayed. High cost risk if a provider retries or is billed per attempt |

**How it works:** `FailoverSmsSender` calls the primary gateway, then the fallback, each with a 5 s timeout (`app.sms.timeout`), inside the OTP request. Worst case an OTP request waits about 10 s before failing. Dispatch SMS go through `core.sms_messages` with a per-tenant daily cap. E-mail goes through Spring Mail (SMTP) from the relay with timeouts of 5 s (connect), 10 s (read) and 10 s (write); a hung mail server therefore delays the relay pass by up to 10 s per message. SMTP authentication and TLS settings are not mapped in the configuration yet, so a managed provider needs a backend change first.

**Diagnosis**
1. Logs: count "Primary SMS gateway failed" and "Both SMS gateways failed" per 5 minutes.
2. Provider status pages and our account (balance, sender id, rate limits). Test each gateway URL from the ops runner with a harmless request.
3. `SELECT status, provider, count(*) FROM core.sms_messages WHERE created_at > now() - interval '1 hour' GROUP BY 1, 2;`
4. E-mail: `SELECT status, count(*), max(last_error) FROM core.notifications WHERE channel = 'EMAIL' AND created_at > now() - interval '1 hour' GROUP BY 1;`

**Mitigation**
- Primary down, fallback up: nothing to do (automatic); tell support OTP is slower by up to 5 s; raise a ticket with the provider.
- Both down: swap the gateway URL in Secrets Manager (`<cell>/sms-primary-url` or `sms-fallback-url`) to a third provider if one is contracted, then `aws ecs update-service --force-new-deployment` (secrets are read at start). Third provider: not yet contracted.
- Meanwhile, point retailers to sales reps who can order on their behalf (portal outage is a product-level fallback in the plan risk table).
- Spend or abuse spike: lower or confirm `tenant_settings.sms_daily_cap_count`; OTP per phone and per IP limits apply (3 per 15 min, 20 per hour per IP, in-process, per instance).
- E-mail failure: after the provider recovers, FAILED notifications (5 attempts) stay failed; re-queue by setting `status = 'PENDING', attempts = 0` for the affected ids (as `migrator`, small batches).

**Escalation:** SEV2 when OTP login is down for more than 15 minutes; SEV3 otherwise. Product owner owns provider contracts and a possible third gateway.

## 5. Stock ledger reconciliation mismatch

**Alerts:** `ReconciliationMismatch` (page), `ReservationRefusalsHigh` (ticket).

| | |
|---|---|
| **Symptom** | The nightly reconciliation (03:00 UTC, `ReconciliationJob`) found a cached balance that differs from its ledger; counter `reconciliation_mismatches_total{kind}` increased; a discrepancy of type RECONCILIATION is open for the tenant |
| **Impact** | Stock or receivable balances for one tenant may be wrong, so orders could be accepted against stock that does not exist or credit could be misjudged. Ledgers are append-only, so the ledger is the truth and the cached balance is suspect |

The job never corrects anything.

**Diagnosis** (per affected tenant; get the tenant from the discrepancy or the log line)
```sql
BEGIN;
SELECT set_config('app.tenant_id', '<tenant-id>', true);
SELECT * FROM core.stock_reconciliation();        -- on_hand / reserved balance vs ledger
SELECT * FROM core.reservation_reconciliation();  -- reserved vs open orders
SELECT * FROM core.receivable_reconciliation();   -- receivable balance vs entries
ROLLBACK;
```
1. Which kind (`kind` label) and which warehouse, product or retailer.
2. Look at the movements or entries of that key around the first divergence: `core.stock_movements` (filter `warehouse_id`, `product_id`, order by `created_at`) or `core.receivable_entries`; compare with `core.audit_log` for the same entity and with deploys at that time.
3. Common causes to check: a code path that wrote a ledger row without updating the balance in the same transaction (a defect), a manual SQL change, a restore or tenant move, a concurrent race (the concurrency tests in `database/scripts/concurrency.sh` cover reservation and credit).
4. Is it still growing? Re-run the function after an hour; a stable difference points to one past event, a growing one to a live defect.

**Mitigation**
- Live defect: stop the source (feature flag in `core.feature_flags` or roll back, [section 7](#7-failed-deploy--rollback)) before repairing anything.
- Repair with a **compensating ledger entry or a reviewed repair script as `migrator`**, never an UPDATE of ledger rows and never by editing the balance alone. Two people review; record the script and output in the incident.
- Resolve the discrepancy in the console (resolution note) only after the functions return no rows.
- If many tenants mismatch: SEV1 and treat as possible data corruption ([production cell runbook](production-cell-runbook.md#3-disaster-recovery-scenarios)).

**Escalation:** page the database lead and the backend lead (stock owner) at once; SEV2 for one tenant, SEV1 for more than one or any growth. Inform the product owner before telling the tenant.

## 6. Cross-tenant leak suspicion (incident)

**Alerts:** none automatic. Triggers: a customer reports seeing another business's data, a security test or pen-test finding, a log or audit anomaly, the isolation suite failing in CI, an unexpected `TENANT_MISMATCH` rate.

| | |
|---|---|
| **Symptom** | A user sees data (orders, retailers, prices, stock, receivables, users) that belongs to another tenant, or a response contains foreign ids |
| **Impact** | Critical: confidentiality breach, legal and contractual duties (data protection notification), loss of trust. Treat as SEV1 until disproven |

**First 30 minutes**
1. Declare a SEV1 security incident; assign an incident commander and a scribe; restrict the channel to need-to-know.
2. **Preserve evidence before changing anything:** save the reporter's request and response (`request_id`), the log window, the audit log rows, a copy of the relevant code revision and the running task definition. Do not delete logs.
3. Reproduce safely on staging with two test tenants, never with real customer data.
4. Contain: if reproducible, disable the affected feature or route (feature flag or edge rule); if the cause is unknown and exposure is ongoing, take the cell to a maintenance page (scale API to 0 or edge block). A short outage is cheaper than a leak.

**Diagnosis**
- Which isolation layer failed? The three layers are the host-resolved tenant and Hibernate filter, PostgreSQL RLS on `app.tenant_id` set per transaction, and the role permissions.
  - Check that the affected query runs as `app` with `app.tenant_id` set (`TenantAwareTransactionManager`); queries on the console connection (`platform_console`, read-only) or run outside a tenant transaction are the usual suspects.
  - Native or JDBC queries that touch `core.*` through `JdbcClient` rely on RLS only.
  - Caches keyed without tenant (the dashboard summary cache is 60 s; the portal catalogue uses ETag and a private cache): check cache keys include the tenant and the user. Shared HTTP caching of authenticated responses at the edge is a risk: confirm `Cache-Control` on affected routes.
  - Cookies and tokens: `TENANT_MISMATCH` handling, host-only cookies (ADR 0013), token audience and cell.
- Determine the scope: which tenants, which users, which fields, since when (deploy history), whether data was only viewed or also changed. Use `core.audit_log` and request logs (`tenant_id` field in logs vs the tenant of the resource).
- Run `database/tests/90_cross_tenant_isolation.sql` via `database/scripts/test.sh` against a copy to confirm the database layer.

**Remediation**
- Fix, add a failing isolation test first, deploy through the normal pipeline with a second reviewer from CODEOWNERS (tenancy, RLS).
- Revoke sessions if tokens may be exposed ([section 10](#10-certificate-and-secret-rotation)).
- Notify per the legal process: the Head of Engineering and the product owner decide, with legal counsel, whether and when customers and regulators are notified. Do not send customer messages from the template without that decision.
- Post-incident review within 5 working days ([template](on-call.md#7-post-incident-review-template)), including why the three layers did not stop it.

**Escalation:** Head of Engineering and product owner immediately; legal and the security owner; pen-test vendor if the finding came from them.

## 7. Failed deploy / rollback

**Alerts:** CloudWatch `unhealthy-hosts`, ECS deployment circuit breaker (service events), `Slo*Burn14` shortly after a release.

| | |
|---|---|
| **Symptom** | New tasks fail health checks or crash-loop; a deployment stays IN_PROGRESS; errors or latency start at release time |
| **Impact** | With rolling deploys at minimum healthy 100% / maximum 200% and the circuit breaker, users are normally unaffected while new tasks fail; if the circuit breaker is bypassed or the bug is behavioural, users see errors |

**Diagnosis**
```bash
aws ecs describe-services --cluster <cell> --services api --query 'services[0].{deployments:deployments,events:events[0:10]}'
aws ecs list-tasks --cluster <cell> --service-name api --desired-status STOPPED   # then describe-tasks for stoppedReason
```
- Stopped reason `Essential container exited` or health check failures: read the log stream of that task (start-up errors: missing secret, bad JWKS, DB credentials, migration expected but absent).
- Behavioural bug: compare error routes with the release diff.
- Database migrations run **before** the deploy as `migrator` (Flyway). Migrations are expand/contract only, so the previous application version still works with the new schema. Confirm the last applied version: `SELECT version, description, success FROM core.flyway_schema_history ORDER BY installed_rank DESC LIMIT 5;` (the Flyway table name and schema depend on the Flyway configuration; adjust).

**Mitigation**
1. Circuit breaker already rolled back: confirm the service runs the previous revision; stop here and investigate the build.
2. Roll back manually to the last known good revision (record both revisions first):
   ```bash
   aws ecs update-service --cluster <cell> --service api --task-definition <family>:<previous-revision>
   aws ecs wait services-stable --cluster <cell> --services api
   ```
3. Never roll back a migration. If the new schema is the problem, fix forward with a new expand/contract migration after review.
4. Feature behind a flag: turn the flag off instead of redeploying.
5. After stabilising: freeze releases, open the post-incident review, add the missing test or check to CI.

**Escalation:** SEV3 if rollback restores service in minutes; SEV2 if the rollback fails or data was written wrongly by the bad version (then also [section 5](#5-stock-ledger-reconciliation-mismatch)). The release owner and the backend lead join.

## 8. Delivery-sync backlog

**Alerts:** none today (no sync metric); route-level 5xx or latency on `POST /api/v1/deliveries/sync` appears in the SLO dashboard (top routes). Reports come from drivers or dispatchers.

| | |
|---|---|
| **Symptom** | Drivers show "pending sync" on their devices; deliveries stay PENDING on trips that were driven; warehouse cannot check in trips; receivable balances do not move |
| **Impact** | Invoices are posted at delivery confirmation, so unsynced deliveries mean no invoice, no receivable and no stock movement yet; collections (COLLECT) not recorded. Data is not lost: the queue lives in each driver's device |

There is no server-side queue: sync is `POST /api/v1/deliveries/sync` (up to 100 actions, each with its own idempotency key; result per action `APPLIED`, `DUPLICATE`, `REJECTED` or `RETRY`). The "backlog" is on the devices.

**Diagnosis**
```sql
-- trips dispatched earlier but still holding pending deliveries (as migrator; add tenant filter as needed)
SELECT t.tenant_id, t.trip_no, t.trip_date, t.driver_id, count(*) AS pending
  FROM core.deliveries d JOIN core.delivery_trips t ON t.tenant_id = d.tenant_id AND t.id = d.trip_id
 WHERE t.status = 'DISPATCHED' AND d.status = 'PENDING' AND t.trip_date < current_date
 GROUP BY 1, 2, 3, 4 ORDER BY t.trip_date;
-- recent sync action keys by outcome window (idempotency scope DELIVERY_ACTION)
SELECT date_trunc('hour', received_at) AS hour, action_type, status, count(*)
  FROM core.idempotency_keys WHERE scope = 'DELIVERY_ACTION' AND received_at > now() - interval '24 hours' GROUP BY 1, 2, 3 ORDER BY 1 DESC;
```
- Server side: 5xx, 429 or slow responses on the sync route (rate limits: 600 requests per minute per user, so a driver's device must not loop); `RETRY` outcomes mean a transient failure the app will retry; `REJECTED` with a `problem` means the server state wins (for example the delivery was already actioned by someone else).
- Client side: the PWA retries with backoff; ask the driver for the device clock (an `occurredAt` more than 5 minutes in the future is flagged `CLOCK_SKEW_SUSPECTED`), connectivity, and app version.
- A burst after a regional telecom outage is expected; compare with the burst test result (capacity report section 3.4, not yet executed).

**Mitigation**
- Server errors: fix per [section 1](#1-api-high-error-rate--latency); devices will resync by themselves, idempotently, so no manual re-entry is needed.
- A rejected conflicting action: a dispatcher resolves it in the console (the driver sees a notice); do not repeat the action manually if the delivery shows the other outcome.
- Device cannot sync at all (corrupt queue): the dispatcher can record the confirmation from the console (`POST /deliveries/{id}/confirm`) with the driver's paper record, then the driver clears the queue. Record both in the incident.
- Month-end or heavy backlog: warn finance that invoices will post late.

**Escalation:** SEV3 for isolated drivers; SEV2 if sync fails for many drivers for more than 30 minutes. Backend lead for server defects, frontend lead for PWA queue defects.

## 9. Export / import stuck

**Alerts:** none (no job-age metric). Reports: "import stays VALIDATING", "export never completes".

| | |
|---|---|
| **Symptom** | An import job remains `QUEUED` or `VALIDATING`; an export stays `QUEUED` or `RUNNING`; the same file cannot be re-uploaded (a running job with the same file is treated as a retry) |
| **Impact** | A tenant cannot finish onboarding or get its file; no other tenant is affected unless the job loads the API (large file in process memory or long transactions) |

**How it works:** an import applies the whole file in one transaction (all or nothing), so a job that died changed nothing and is safe to run again. `ImportRecoveryJob` requeues jobs left QUEUED or VALIDATING longer than 15 minutes (`app.jobs.import-stale-after`), every 5 minutes, under ShedLock. Exports have statuses QUEUED, RUNNING, COMPLETED, FAILED, EXPIRED (files expire after 7 days).

**Diagnosis** (as `migrator`)
```sql
SELECT id, tenant_id, import_type, status, total_rows, error_rows, started_at, now() - updated_at AS stale_for, requested_by
  FROM core.import_jobs WHERE status IN ('QUEUED','VALIDATING') ORDER BY created_at;
SELECT id, tenant_id, export_type, status, started_at, now() - updated_at AS stale_for, error_message
  FROM core.export_jobs WHERE status IN ('QUEUED','RUNNING') ORDER BY created_at;
SELECT name, lock_until, locked_by FROM core.shedlock WHERE name = 'import-recovery';
```
- Blocked long statements or locks in `pg_stat_activity` ([section 2](#2-db-saturation--connection-exhaustion)); `statement_timeout` is 5 s for `app` unless the job raises it.
- Files: imports and exports use the file store. **Today only a local-disk store exists** (`LocalFileStore`, default under the JVM temp dir): on a multi-task cell the task that wrote the file may differ from the one that reads it, which makes jobs fail or stick. This is a launch blocker until the S3 adapter ships ([cell README](../../../infra/terraform/cell/README.md)).
- Memory: `JvmHeapHigh` around the job time; the CSV limit is 10 MB.

**Mitigation**
- Wait for the recovery job (up to 20 minutes), or check the log for its requeue message.
- Cancel and re-upload: `POST /api/v1/imports/{id}/cancel` works for QUEUED or VALIDATING; then upload again with a new idempotency key (the console can do this for the tenant).
- Export failed or expired: ask the user to request a new one.
- If a worker instance is wedged: stop that task; the lock expires and another instance continues.
- Error report CSV missing: re-run validation by re-uploading.

**Escalation:** SEV4 for one tenant; SEV3 if it blocks a launch or pilot onboarding (notify the onboarding owner, see the [pilot runbook](pilot-tenant-onboarding-runbook.md)); backend lead for repeated stuck jobs.

## 10. Certificate and secret rotation

**Alerts:** none yet. Recommended: ACM `DaysToExpiry` alarm (not in Terraform), calendar reminders for rotations.

| | |
|---|---|
| **Symptom** | Browser TLS errors (expired certificate), failed API start-up after a secret change, mass logouts after a key change, SMS or database auth failures after credential changes |
| **Impact** | TLS expiry makes every tenant unreachable (SEV1). Wrong secret changes cause failed deploys or authentication failures |

Rules: values are never in Terraform state, tickets or chat; two people for production secret changes; all secrets are read at **start-up**, so a change takes effect after `aws ecs update-service --force-new-deployment` (rolling, no downtime with 2+ tasks).

| Secret | Frequency | Procedure | Side effects |
|---|---|---|---|
| TLS certificate (ACM, `*.<staff_domain>`, `*.<portal_domain>`, console host) | auto-renews if DNS-validated; check 30 days before expiry | Confirm validation records exist; if expired, request a new certificate, update `certificate_arn`, apply | None if done before expiry |
| Access-token signing keys (`jwt-signing-keys`, JWKS) | 6 months, or at once on suspicion | Generate a new P-256 key with a new `kid`; **add it in front** of the set (first key signs, every key verifies); deploy; after the access-token TTL (10 minutes by default) plus margin, remove the old key; deploy | No logouts: refresh tokens are opaque and stored hashed |
| Platform admin signing keys (`platform-jwt-signing-keys`) | 6 months | Same as above for the console | Console sessions renew |
| OTP pepper (`otp-pepper`) | yearly, or on suspicion | Replace value, deploy | Pending OTP codes (5 minute life) stop working |
| TOTP encryption key (`totp-encryption-key`) | yearly, or on suspicion | **No re-encryption tooling exists** for `platform_admins.totp_secret_enc`; do not change the key until it does, or every platform admin must be re-enrolled by a break-glass procedure that does not exist yet | Gap |
| Database `app` and `platform_console` passwords | 90 days | `ALTER ROLE app PASSWORD ...` as the master user, update the secret, force a new deployment; old tasks lose connections until replaced, so do it in a quiet window. A zero-downtime dual-role scheme does not exist | Short error spike if done carelessly |
| RDS master secret | managed by RDS (automatic rotation) | Confirm rotation status in Secrets Manager | Bootstrap and ops tasks read it fresh |
| SMS gateway URLs and credentials | per provider policy | Update secret, force new deployment; test an OTP | OTP failures if wrong |
| Mail credentials | per provider policy | Not mapped in the backend yet (gap) | n/a |
| Compromise of any of the above | immediate | Rotate, then end sessions: `POST /api/v1/auth/logout-all` per user, or revoke all refresh tokens of a tenant in `core.refresh_tokens` (`revoked_at`, reason `ADMIN`) as a reviewed script | All users re-login |

Checklist after any rotation: new tasks healthy, login works on a smoke tenant, OTP works, console login works, no secret value in logs, the rotation recorded (date, who, secret name, not value) in the operations log.

**Escalation:** security owner for suspected compromise (also open [section 6](#6-cross-tenant-leak-suspicion-incident) if tenant data may be exposed); Head of Engineering for TLS expiry.
