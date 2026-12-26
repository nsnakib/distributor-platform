# Connection budget and timeouts (DB-9.02)

## Role settings (applied by `database/bootstrap/cell-roles.sql`; re-run it on every cell)

| Role | Connection limit | statement_timeout | idle_in_transaction_session_timeout | lock_timeout | Used by |
|---|---|---|---|---|---|
| `app` | 120 | 5 s | 30 s | 3 s | API and worker pools (HikariCP) |
| `outbox_relay` | 4 | default | default | default | outbox relay |
| `maintenance` | 2 | default | default | default | partition jobs, `ensure_monthly_partitions` |
| `migrator` | 4 | none (DDL) | none | set per migration | Flyway, `purge_tenant` |
| `platform_console` | 4 | default | default | default | admin console (read-only) |

- Reports and exports that legitimately need more than 5 s raise the timeout for one transaction only: `SET LOCAL statement_timeout = '60s'`. They run on the replica from stage 2 onwards.
- `idle_in_transaction_session_timeout` 30 s ends sessions that leak a transaction. The backend must never hold a transaction open across a remote call.

## Budget

`total = API instances × pool + workers × pool + relay + maintenance + migrator + console ≤ 80% of max_connections`

| Stage | API | Workers | Others | Total | Instance |
|---|---|---|---|---|---|
| 1 (launch) | 4 × 10 = 40 | 1 × 5 | 4 + 2 + 4 + 4 | **59** | `max_connections` 200 → budget 160 |
| 2 | up to 20 × 10 = 200 | 4 × 5 | 14 | 234 | over budget → **PgBouncer** (transaction mode) with 60–80 server connections |

Rules for the backend lead:
- **HikariCP:** `maximumPoolSize=10` for API instances and 5 for workers; `autoCommit=false`; `connectionTimeout=3000`; `maxLifetime=1800000`.
- **Do not raise pools to absorb latency.** The 2.4 ms average transaction in the load test means 10 connections serve more than 4,000 tps per instance.
- **Autoscaling cap:** the API autoscaler maximum × pool size must stay within the `app` connection limit (120). Raise the limit together with `max_connections`, never on its own.
- **PgBouncer is safe to add** because tenant context is transaction-local and the app uses no session state.

## Alerts

- Connections in use above 80% of the budget for 5 minutes.
- `idle in transaction` sessions older than 10 s.
- Any `lock_timeout` or `statement_timeout` error rate above 0.1% of requests.
