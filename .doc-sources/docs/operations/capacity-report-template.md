| | |
|---|---|
| **Status** | TEMPLATE. No load test has been executed. Every result cell is empty on purpose |
| **Owner** | Platform / QA engineer (PQ-9.01) |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Capacity Report (template)

> Fill this in after the runs described in [`loadtest/README.md`](../../../loadtest/README.md). Do not copy numbers from design documents into the result tables; a cell that was not measured stays `not yet executed`. The report is evidence for gate G4 ([go / no-go checklist](go-no-go-checklist.md), item "targets met at 2x peak").

Related: [Cost Model](cost-model.md) · [SLOs and alerting](slos-and-alerting.md) · [Production cell runbook](production-cell-runbook.md) · [Connection budget](../../../database/runbooks/connection-budget.md)

## 1. Run record

| Field | Value |
|---|---|
| Report status | not yet executed |
| Environment | not yet executed (staging cell name, built by Terraform from `infra/terraform/cell`?) |
| Application version / image digest | not yet executed |
| Database | not yet executed (instance class, storage, `max_connections`, parameter group) |
| API tasks (count, vCPU, memory), pool size | not yet executed |
| Load generator (count, size, region, IPs) | not yet executed |
| Data set | not yet executed (tenants, retailers, products, orders already in DB, DB size before run) |
| k6 version, script git revision | not yet executed |
| Run date, operator | not yet executed |

## 2. Planned peak (inputs, to be confirmed by the product owner)

The PRD (section 7) fixes stage 1 at about 100 distributors, 5,000 staff users, 50,000 retailer users and 100,000 orders a day, and API targets p95 < 300 ms (reads) and < 500 ms (writes) at planned peak, load tested at 2x. It does not define the peak-hour share or the request mix. The values below are the defaults in `loadtest/lib/config.js`; they are **assumptions**, not requirements.

| Input | Default | Confirmed value |
|---|---|---|
| Orders per day (D) | 100,000 | not yet confirmed |
| Peak-hour share of daily orders (s) | 15% | not yet confirmed |
| Portal share of orders | 30% | not yet confirmed |
| Share of orders that go ON_HOLD | 10% | not yet confirmed |
| Dashboard views per second at peak | 3 | not yet confirmed |
| Tenant skew (share of traffic on the largest tenant) | 0 (uniform) | not yet confirmed |

Derived (formulas, evaluate with the confirmed inputs):

| Quantity | Formula | Value |
|---|---|---|
| Peak orders per second | `D x s / 3600` (defaults: 4.17) | not yet executed |
| 2x peak orders per second | `2 x D x s / 3600` | not yet executed |
| Peak requests per second (R1) | `sum over flows (flow rate x requests per iteration)`, requests per iteration taken from the k6 `http_reqs` per scenario, not guessed | not yet executed |
| 2x peak requests per second (R2) | `2 x R1` | not yet executed |
| Per-tenant request rate | `R1 x tenant share`. Must stay below the 6,000 / min (100 / s) tenant limit and 600 / min (10 / s) user limit of API design 5.9 | not yet executed |

## 3. Results by run

Pass criteria (from the PRD and `loadtest/lib/config.js`): p95 read < 300 ms, p95 write < 500 ms, unexpected-error rate < 0.1%, no dropped iterations, no 429 caused by the platform's own limits.

### 3.1 Planned peak (MULTIPLIER=1, hold 20 min)

| Metric | Reads | Writes | Pass? |
|---|---|---|---|
| Requests per second (average over hold) | not yet executed | not yet executed | |
| p50 / p90 / p95 / p99 (ms) | not yet executed | not yet executed | |
| Unexpected-error rate | not yet executed | not yet executed | |
| Business refusals (409/412/422) share | not yet executed | not yet executed | |
| Dropped iterations | not yet executed | | |

### 3.2 2x peak (MULTIPLIER=2, hold 20 min), gate G4

| Metric | Reads | Writes | Pass? |
|---|---|---|---|
| Requests per second | not yet executed | not yet executed | |
| p50 / p90 / p95 / p99 (ms) | not yet executed | not yet executed | |
| Unexpected-error rate | not yet executed | not yet executed | |
| Business refusals share | not yet executed | not yet executed | |
| Dropped iterations | not yet executed | | |

### 3.3 Four-hour soak (MULTIPLIER=1)

| Metric | Hour 1 | Hour 2 | Hour 3 | Hour 4 | Drift (h4 vs h1) |
|---|---|---|---|---|---|
| p95 read (ms) | not yet executed | not yet executed | not yet executed | not yet executed | |
| p95 write (ms) | not yet executed | not yet executed | not yet executed | not yet executed | |
| Unexpected-error rate | not yet executed | not yet executed | not yet executed | not yet executed | |
| JVM heap after GC (MiB), per task | not yet executed | not yet executed | not yet executed | not yet executed | |
| GC pause p99 (ms) | not yet executed | not yet executed | not yet executed | not yet executed | |
| Hikari pending threads (max) | not yet executed | not yet executed | not yet executed | not yet executed | |
| DB connections (max) | not yet executed | not yet executed | not yet executed | not yet executed | |
| DB storage growth (GiB) | not yet executed | not yet executed | not yet executed | not yet executed | |
| Outbox backlog (max) / dead letters | not yet executed | not yet executed | not yet executed | not yet executed | |

Soak pass: no upward trend in heap after GC or in p95, no connection leak, outbox backlog returns to ~0, zero dead letters.

### 3.4 Delivery-sync burst

| Metric | Value |
|---|---|
| Drivers (VUs) x batch size | not yet executed |
| Deliveries built in setup / required | not yet executed |
| Batch p50 / p95 / max (ms) | not yet executed |
| Actions APPLIED / DUPLICATE / REJECTED / RETRY (burst) | not yet executed |
| Replay: share of actions DUPLICATE (must be 100%) | not yet executed |
| Stock and receivable reconciliation after the burst (`core.stock_reconciliation()`, `core.receivable_reconciliation()` must return no rows) | not yet executed |
| Proposed batch p95 threshold (2,000 ms, not from the PRD) met? | not yet executed |

### 3.5 Latency by endpoint (2x peak)

| Endpoint (k6 `name` tag) | Kind | Requests | p95 (ms) | Errors |
|---|---|---|---|---|
| portal catalogue | read | not yet executed | not yet executed | not yet executed |
| portal cart put | write | not yet executed | not yet executed | not yet executed |
| portal checkout | write | not yet executed | not yet executed | not yet executed |
| orders create+submit | write | not yet executed | not yet executed | not yet executed |
| orders list / get | read | not yet executed | not yet executed | not yet executed |
| orders approve | write | not yet executed | not yet executed | not yet executed |
| pick-tasks list / start / pick line / complete | read / write | not yet executed | not yet executed | not yet executed |
| payments list / record | read / write | not yet executed | not yet executed | not yet executed |
| dashboard summary | read | not yet executed | not yet executed | not yet executed |
| stock balances | read | not yet executed | not yet executed | not yet executed |

## 4. Resource use at 2x peak

| Resource | Peak | Average | Limit | Source |
|---|---|---|---|---|
| API CPU, per task (%) | not yet executed | not yet executed | 60% sizing target | ECS/Container metrics |
| API memory, per task (MiB) | not yet executed | not yet executed | | |
| Hikari active / pending connections per task | not yet executed | not yet executed | pool 10 | `hikaricp_connections_active`, `_pending` |
| DB CPU (%) | not yet executed | not yet executed | 60% (scaling trigger, architecture 6) | RDS Performance Insights |
| DB connections | not yet executed | not yet executed | 80% of `max_connections` (160 of 200) | RDS `DatabaseConnections` |
| DB write / read latency (ms) | not yet executed | not yet executed | 20 ms alarm | RDS `WriteLatency`, `ReadLatency` |
| DB IOPS / throughput | not yet executed | not yet executed | provisioned | RDS |
| DB top statements by total time | not yet executed | | | `pg_stat_statements` (`database/perf/top_statements.sql`) |
| Load balancer 5xx, target response time | not yet executed | not yet executed | | ALB |

## 5. Saturation (find the knee)

Increase MULTIPLIER in steps (1, 1.5, 2, 3, 4) with the same data until a threshold fails. The first failing step is the saturation point `S`.

| MULTIPLIER | Requests per second | p95 read (ms) | p95 write (ms) | Error rate | First bottleneck |
|---|---|---|---|---|---|
| 1 | not yet executed | | | | |
| 1.5 | not yet executed | | | | |
| 2 | not yet executed | | | | |
| 3 | not yet executed | | | | |
| 4 | not yet executed | | | | |

## 6. Sizing formulas

Let `P_ok` be the highest requests per second per API task at which both p95 thresholds hold and task CPU is at most 60%, measured with a fixed number of tasks (run the same mix with 1, 2, and 4 tasks to check linearity).

| Output | Formula | Result |
|---|---|---|
| API tasks for planned peak | `max(2, ceil(R1 / P_ok)) + 1` (the +1 survives losing one AZ) | not yet executed |
| API tasks for 2x peak (autoscaling maximum) | `ceil(R2 / P_ok) + 1` | not yet executed |
| Connections from the API | `tasks x pool size (10)`; must be <= `app` role limit (120) and, with workers, relay, maintenance, migrator, console, <= 80% of `max_connections` ([budget](../../../database/runbooks/connection-budget.md)) | not yet executed |
| Concurrent DB connections needed (Little's law) | `transactions per second x mean transaction time`, take from `pg_stat_statements` over the 2x run | not yet executed |
| PgBouncer needed? | yes when `max tasks x 10 + others > 0.8 x max_connections` | not yet executed |
| DB vCPU | `DB CPU at 2x / 0.6 x current vCPU`, round up to the next instance class | not yet executed |
| DB memory | working set (hot indexes + tables) from the soak; shared_buffers + cache hit ratio >= 99% | not yet executed |
| DB storage per day | `(size at end of soak - size at start) / soak hours x 24 x (D / orders created in soak per day-equivalent)`; scale with the partition plan ([partitioning](../../../database/runbooks/partitioning.md)) | not yet executed |
| Tenants per cell | `0.7 x S_orders_per_day / average orders per tenant per day`, where `S_orders_per_day` is the saturation point converted to daily orders using the confirmed peak-hour share (architecture: new cell at 70% of measured capacity or 500 tenants) | not yet executed |
| Cost per cell | [cost model](cost-model.md) line items re-priced with the measured task count and instance class | not yet executed |

## 7. Findings and actions

| # | Finding | Evidence (dashboard / query link) | Severity | Owner | Fix / ticket | Re-test result |
|---|---|---|---|---|---|---|
| | not yet executed | | | | | |

## 8. Conclusion and sign-off

| Question | Answer |
|---|---|
| Targets met at planned peak? | not yet executed |
| Targets met at 2x peak (G4)? | not yet executed |
| Soak clean? | not yet executed |
| Delivery-sync burst clean? | not yet executed |
| Recommended production sizing | not yet executed |
| Signed (Platform / QA engineer, Head of Engineering) | not yet signed |
