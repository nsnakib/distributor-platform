| | |
|---|---|
| **Status** | Draft. Rules and dashboard written and rule-tested; never run against live traffic |
| **Owner** | Platform engineer (PQ-9.03); SLO targets approved by the Head of Engineering |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# SLOs and Alerting

> Targets come from the PRD (section 7: 99.5% monthly availability, API p95 under 300 ms for reads and under 500 ms for writes) and the architecture (section 7, 13). Alerts fire on **error-budget burn**, not on single thresholds, so a short blip does not page and a slow leak does not hide. Nothing in this document has been measured: no SLI value exists yet.

Related: [Runbooks](runbooks.md) · [On-call](on-call.md) · [Observability definitions](../../../infra/observability/README.md) · [System Architecture](../architecture/system-architecture.md)

## 1. SLIs

All SLIs are computed from Micrometer's `http_server_requests_seconds_*` series scraped from the API (labels `method`, `status`, `uri` route template, `outcome`), restricted to `uri=~"/api/v1/.*"`. Routes that do not exist (`NOT_FOUND`) and actuator paths are therefore excluded.

| SLI | Good event | Total events | Notes |
|---|---|---|---|
| Availability | request whose status is not 5xx | all `/api/v1` requests | 4xx (including 429 rate limiting and 422 business refusals) are good: the platform answered correctly |
| Read latency | GET/HEAD answered in under 300 ms | all GET/HEAD | needs the 0.3 s histogram bucket |
| Write latency | POST/PUT/PATCH/DELETE answered in under 500 ms | all writes | needs the 0.5 s bucket |

Latency excludes `/api/v1/imports*` and `/api/v1/exports*` (multipart upload, CSV download, long by nature). Delivery-sync batches (`POST /api/v1/deliveries/sync`) are in the write SLI today; if the burst test shows batches of 100 actions cannot meet 500 ms, split them out with their own objective (the load test proposes 2,000 ms per batch, not yet agreed).

SLIs are measured at the application. Load balancer and edge failures (TLS, 502/503 from the ALB, CDN) are invisible to them; the CloudWatch ALB alarms in `infra/terraform/cell/observability.tf` cover that gap until synthetic probing exists.

## 2. SLOs and error budgets

Window: rolling 30 days.

| SLO | Target | Error budget | In concrete terms |
|---|---|---|---|
| Availability | 99.5% of requests are not 5xx | 0.5% of requests | about 3 h 36 min of total outage per 30 days at constant traffic |
| Read latency | 95% of reads under 300 ms | 5% of reads may be slower | the PRD's "p95 under 300 ms" expressed as an SLO |
| Write latency | 95% of writes under 500 ms | 5% of writes may be slower | the PRD's "p95 under 500 ms" |

Notes:
- The global GA target is 99.9% per cell (architecture section 7); this document is the MVP (stage 1) policy. Moving to 99.9% changes the budget to 0.1% and every threshold below (`factor x budget`).
- Latency SLOs are loose on purpose (they restate the NFR). After a quarter of data, set a stricter internal objective (for example 99% under 1 s) so the 95% line is not the only signal.
- Per-tenant SLOs are not possible yet (section 6, gap 4).

### Budget policy

| Budget remaining (availability) | Action |
|---|---|
| More than 50% | Normal release cadence |
| 25% to 50% | Review the top error routes weekly; no risky migrations without sign-off |
| Under 25% | Only fixes and reliability work ship; the Head of Engineering approves exceptions |
| Exhausted (SLO missed) | Release freeze except fixes for the cause; post-incident review within 5 working days ([template](on-call.md#7-post-incident-review-template)); reliability items scheduled before new features |

## 3. Burn-rate alerting

Burn rate = observed bad-event ratio / budget. A burn rate of 1 uses exactly the budget over 30 days. Each tier needs **both** a long window (is it significant?) and a short window (is it still happening?), the multi-window multi-burn-rate method.

| Tier | Burn rate | Long + short window | Budget used if it continues for the long window | Severity | Wait (`for`) | Action |
|---|---|---|---|---|---|---|
| 1 | 14.4x | 1 h + 5 m | 2% | page | 2 m | Wake someone: acute outage or severe degradation |
| 2 | 6x | 6 h + 30 m | 5% | page | 15 m | Page: sustained problem, will exhaust the budget in 5 days |
| 3 | 3x | 1 d + 2 h | 10% | ticket | 1 h | Work it in the same working day |
| 4 | 1x | 3 d + 6 h | 10% | ticket | 3 h | Slow leak; fix this week |

Thresholds (the ratio of bad events at which the tier fires), in `infra/observability/slo-alerts.yml`:

| SLO | 14.4x | 6x | 3x | 1x |
|---|---|---|---|---|
| Availability (budget 0.5%) | 7.2% | 3% | 1.5% | 0.5% |
| Read latency (budget 5%) | 72% | 30% | 15% | 5% |
| Write latency (budget 5%) | 72% | 30% | 15% | 5% |

Why the latency fast-burn thresholds look extreme: with a 5% budget, 14.4x means 72% of reads are slow, which is effectively an outage; the 3x and 1x tiers are the useful latency signals. That is arithmetic, not a bug.

Guards:
- **Minimum traffic:** a tier fires only if the long window saw at least 50 requests (`sli:*_requests:rate<window> x window seconds >= 50`), so a handful of failures at night do not page. Tune after launch.
- **No traffic:** the ratio is undefined (no series), so nothing fires. "No metrics at all" is covered by `ApiMetricsAbsent` and `ApiTargetDown`.
- Each alert links its runbook (`runbook_url`) and the SLO dashboard.

## 4. Other alerts

| Alert | Condition | Severity | Runbook |
|---|---|---|---|
| `ApiTargetDown` | an API instance is not scrapeable for 2 m | page | [1](runbooks.md#1-api-high-error-rate--latency) |
| `ApiLessThanTwoInstances` | fewer than 2 healthy instances for 5 m (availability design) | page | [1](runbooks.md#1-api-high-error-rate--latency) |
| `ApiMetricsAbsent` | the scrape job returns nothing for 10 m | page | [1](runbooks.md#1-api-high-error-rate--latency) |
| `HikariPoolSaturated` | threads pending for a connection for 5 m | page | [2](runbooks.md#2-db-saturation--connection-exhaustion) |
| `HikariAcquireTimeouts` | any acquire timeout in 10 m | page | [2](runbooks.md#2-db-saturation--connection-exhaustion) |
| `JvmHeapHigh` | heap above 90% for 15 m | ticket | [1](runbooks.md#1-api-high-error-rate--latency) |
| `OutboxDeadLetters` / `OutboxDeadLettersBurst` | any / more than 20 dead letters in 15 m | ticket / page | [3](runbooks.md#3-outbox-backlog-and-dead-letters) |
| `ReconciliationMismatch` | a ledger mismatch in 24 h (existing, `inventory-alerts.yml`) | page | [5](runbooks.md#5-stock-ledger-reconciliation-mismatch) |
| `ReservationRefusalsHigh` | over 30% refusals for 30 m (existing) | ticket | [5](runbooks.md#5-stock-ledger-reconciliation-mismatch) |
| CloudWatch: RDS CPU, storage, memory, connections, latency, disk queue, replica lag | `infra/terraform/modules/cell-database/alarms.tf` | page | [2](runbooks.md#2-db-saturation--connection-exhaustion) |
| CloudWatch: ALB target 5xx, unhealthy targets, running tasks low | `infra/terraform/cell/observability.tf` | page | [1](runbooks.md#1-api-high-error-rate--latency), [7](runbooks.md#7-failed-deploy--rollback) |

Alert rules (definition of done, platform backlog): every alert has an owner (the `team` label) and a runbook; a page must be actionable at 03:00 and need a human; everything else is a ticket.

## 5. Dashboards

| Dashboard | File | Purpose |
|---|---|---|
| SLO overview | `infra/observability/slo-dashboard.json` | SLIs, budget remaining, burn rates, p95, 5xx by route, 429, Hikari, heap, outbox, reconciliation |
| Inventory ledger | `infra/observability/inventory-dashboard.json` | Reconciliation and reservations |
| RDS | CloudWatch / Performance Insights | CPU, connections, waits, top SQL |
| Capacity | k6 results plus the SLO dashboard | [capacity report](capacity-report-template.md) |

Not yet built (needs metrics from section 6): SMS spend and failover, outbox backlog, sync backlog (PQ-7.01 asked for these dashboards; the underlying metrics do not exist in the code).

## 6. Gaps and prerequisites (found by reading the code)

| # | Gap | Effect | Needed |
|---|---|---|---|
| 1 | `/actuator/prometheus` is denied by `SecurityConfig` (`/actuator/**` denyAll except health/info) and no management port is set | No scraper can read metrics: every alert in this document is dead | Management port inside the VPC or a dedicated security chain; verify with a scrape from the collector |
| 2 | No histogram buckets configured for `http.server.requests` | Latency SLIs and p95 panels empty | `management.metrics.distribution.slo.http.server.requests=100ms,300ms,500ms,1s,2s` (the 300 ms and 500 ms bounds are mandatory) |
| 3 | Only three custom metrics exist: `stock.reservations{result}`, `outbox.dead_letters`, `reconciliation.mismatches{kind}` | No outbox backlog or age, SMS failover or spend, sync backlog, import/export job age, job heartbeat | Add gauges/counters (outbox unpublished count and oldest age, `sms.send{provider,result}`, `sync.actions{outcome}`, job duration/heartbeat) and then the alerts listed in `slo-alerts.yml` |
| 4 | HTTP metrics have no `tenant` label | No per-tenant error or latency view; noisy-neighbour detection relies on logs | Add the top-50 tenant label rule (decision D16) |
| 5 | Log-only signals (SMS failover warnings, scheduler errors) | Cannot alert | Log-derived metrics in the log pipeline, which is not built |
| 6 | Alert routing and paging tool not chosen; SNS topic only | Alerts cannot reach a human | Choose the tool, connect Alertmanager and the SNS topic, record it in `on-call.md` |
| 7 | No traces or error tracking deployed (PQ-2.01 pending) | Slower diagnosis | See PQ-2.01 |

## 7. Verification status

| Item | Status |
|---|---|
| `promtool check rules` on `slo-alerts.yml` and `inventory-alerts.yml` | passed (local `prom/prometheus:v2.52.0` image) |
| `promtool test rules slo-alerts.test.yml` (synthetic series: 10% errors fires, 0.1% silent, traffic guard, latency burn, excluded routes, dead letters) | passed |
| Rules loaded into a running Prometheus, each alert fired end to end to a human | not yet executed |
| Dashboard imported into Grafana and checked against live data | not yet executed |
| Thresholds validated against a real baseline (capacity report) | not yet executed |

## 8. Review

SLO targets, thresholds and the minimum-traffic guard are reviewed monthly in the operations meeting and after every SEV1 or SEV2. Changes go through a pull request that updates the rules, the tests and the tables above together.

| Role | Name | Approved on |
|---|---|---|
| Head of Engineering | | not yet approved |
| Platform engineer | | not yet approved |
