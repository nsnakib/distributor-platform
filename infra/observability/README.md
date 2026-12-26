# Observability definitions

The API exposes metrics at `/actuator/prometheus` (Micrometer). Policy, SLO targets, burn-rate windows and the metric gaps are in [slos-and-alerting.md](../../.doc-sources/docs/operations/slos-and-alerting.md); on-call and incident handling in [on-call.md](../../.doc-sources/docs/operations/on-call.md) and [runbooks.md](../../.doc-sources/docs/operations/runbooks.md).

| File | What | Status |
|---|---|---|
| `inventory-alerts.yml` | Alerts for ledger mismatches and reservation refusals (PQ-4.01) | `promtool check rules`: passed (2 rules). Not loaded into a running Prometheus |
| `inventory-dashboard.json` | Grafana dashboard for the above | Not imported anywhere yet |
| `slo-alerts.yml` | Recording rules for the availability and latency SLIs over 5m, 30m, 1h, 2h, 6h, 1d, 3d, multi-window burn-rate alerts (14.4x 1h+5m, 6x 6h+30m, 3x 1d+2h, 1x 3d+6h), and saturation and outbox alerts (PQ-9.03) | `promtool check rules`: passed (69 rules). Unit-tested with synthetic series, not with live data. Not loaded into a running Prometheus |
| `slo-alerts.test.yml` | `promtool test rules` cases for `slo-alerts.yml`: fires at 10% errors, silent at 0.1%, minimum-traffic guard, latency burn, import routes excluded, dead letters | passed (promtool 2.52, local image) |
| `slo-dashboard.json` | Grafana dashboard: SLIs, budget remaining, burn rates, p95, 5xx by route, Hikari, heap, outbox (PQ-9.03) | JSON parses; not imported into Grafana, panels not eyeballed |

## Validate

```bash
promtool check rules slo-alerts.yml inventory-alerts.yml
promtool test rules slo-alerts.test.yml
# without a local promtool:
docker run --rm --entrypoint promtool -v "$PWD":/w:ro -w /w prom/prometheus:v2.52.0 check rules slo-alerts.yml
```

`slo-alerts.yml` is maintained by hand (the rules follow one pattern per SLO and window): if you change a window or budget, change the thresholds in the policy table of `slos-and-alerting.md` too and rerun the tests.

## Load

- Prometheus: add `slo-alerts.yml` and `inventory-alerts.yml` to `rule_files`; scrape job must be named `api` (the rules select `job="api"`; edit the selector if not).
- Grafana: import both dashboards, pick the Prometheus data source. `slo-dashboard.json` reads the recorded `sli:*` series, so load the rules first.
- Every alert carries `severity` (`page` or `ticket`), `team` and a `runbook_url` into `docs/operations/runbooks.md`.

## What must be true before these rules can fire (open items, found by reading the backend)

1. **The metrics endpoint is not reachable by a scraper.** `SecurityConfig` denies all `/actuator/**` except health and info, and no management port is configured, so `GET /actuator/prometheus` is rejected. Needs a separate management port (bound inside the VPC) or a dedicated security chain.
2. **No latency histogram.** `application.yml` sets no `management.metrics.distribution.*`, so `http_server_requests_seconds_bucket` is absent and the latency SLIs and p95 panels have no data. Add `management.metrics.distribution.slo.http.server.requests=100ms,300ms,500ms,1s,2s` (exact 0.3 and 0.5 boundaries are required by the rules).
3. **Custom business metrics are few:** only `stock.reservations{result}`, `outbox.dead_letters`, `reconciliation.mismatches{kind}`. No outbox backlog or age, SMS failover count, sync backlog, import/export job age or scheduled-job heartbeat; those alerts are listed as "not written" in `slo-alerts.yml` and in the SLO document section 6.
4. **No per-tenant label** on HTTP metrics (system architecture 13 promises the top 50 tenants as a label, decision D16). Tenant-level SLOs and noisy-neighbour detection use logs for now.
5. **Alert on log-only signals** (SMS gateway failover, scheduler failures) needs a log-based metric in the log pipeline, which does not exist yet.
