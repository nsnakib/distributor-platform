# Query performance report (DB-3.05, DB-7.02, DB-9.01)

Dataset: `database/seed/synthetic_tenants.sql` with the defaults: 100 tenants, 142,800 orders, 643,913 order lines, 1,256,500 stock movements and 227,710 receivable entries. Tenant `synth-001` is the largest (20× the volume of the others).
Environment: local Docker PostgreSQL 18 (laptop). All queries run as role `app` under RLS, exactly as the API runs them.
Re-run with `database/scripts/perf.sh [db] [clients] [seconds]`. The raw outputs are saved next to this file (`hot-queries.txt`, `pgbench.txt`, `top-statements.txt`).

## 1. Hot queries: EXPLAIN ANALYZE on the largest tenant

Every one of the 26 hot queries in database design 8.2 is within its target. No plan sequentially scans a large table. For each query the best of three warm runs is reported.

| # | Query | Target ms | Measured ms |
|---|---|---|---|
| 1 | Order list by status (page 50) | 50 | 0.09 |
| 2 | Order list, keyset page 2 | 50 | 0.15 |
| 3 | Retailer order history (portal) | 30 | 0.03 |
| 4 | Warehouse queue | 20 | 0.11 |
| 5 | My retailers (sales rep) | 30 | 0.06 |
| 6 | Product search (trigram) | 80 | 0.17 |
| 7 | Product by barcode | 10 | 0.01 |
| 8 | Price resolution, 50 lines | 20 | 0.16 |
| 9 | Discount rules for 50 products | 20 | 0.05 |
| 10 | Availability on order entry | 5 | 0.12 |
| 11 | Credit check (locks the balance row) | 10 | 0.32 |
| 12 | Duplicate check (D23) | 10 | 0.12 |
| 13 | Stock card, latest 50 movements | 100 | 0.04 |
| 14 | Dispatch board | 50 | 0.10 |
| 15 | Driver's trips (PWA) | 30 | 0.02 |
| 16 | Retailer statement, 90 days | 50 | 0.67 |
| 17 | Payment verification queue | 20 | 0.02 |
| 18 | Audit by entity | 100 | 0.02 |
| 19 | Audit viewer default page | 100 | 0.03 |
| 20 | Dashboard: orders by status today | 200 | 0.18 |
| 21 | Dashboard: receivables summary | 200 | 0.10 |
| 22 | Dashboard: low stock | 200 | 1.02 |
| 23 | Dashboard: pending work | 200 | 0.08 |
| 24 | Nightly stock reconciliation (whole tenant) | 5000 | 78.9 |
| 25 | Nightly receivable reconciliation (whole tenant) | 5000 | 8.7 |
| 26 | Nightly reservation reconciliation (whole tenant) | 5000 | 2.1 |

No covering indexes were needed: the tenant-first indexes from the migrations serve every query.

## 2. Load test: pgbench and the top 20 statements

The workload (`database/perf/workload.pgbench`) is a mix of API-shaped transactions across all 100 tenants, run by 32 clients for 60 s.
- Each transaction sets the tenant context with `set_config(..., true)`, the same way the backend does.
- The mix:
  - 25% order lists
  - 15% product search
  - 15% availability
  - 10% credit check
  - 10% retailer history
  - 8% route retailers
  - 7% stock card
  - 4% statement
  - 6% dashboards

| Result | Value |
|---|---|
| Transactions | 799,587 in 60 s (13,327 tps) |
| Failed | 0 |
| Average latency | 2.39 ms (stddev 3.3 ms) |
| Deadlocks | 0 |

Top statements by total time (from `pg_stat_statements`):

| Rank | Statement | Calls | Mean ms | Max ms |
|---|---|---|---|---|
| 1 | `credit_check(...)` | 80,077 | 0.88 | 69.4 |
| 2 | Product search (trigram ILIKE) | 119,898 | 0.45 | 10.7 |
| 3 | Balance row lock inside `credit_check` | 80,077 | 0.63 | 69.2 |
| 4 | Order list by status | 199,495 | 0.12 | 6.9 |
| 5 | `retailer_statement(...)` | 32,063 | 0.36 | 21.4 |
| 6 | Availability | 120,019 | 0.09 | 7.7 |
| 7 | Route retailers | 64,161 | 0.14 | 4.0 |
| 8 | Credit check aggregate | 80,077 | 0.09 | 6.8 |
| 9 | `dashboard_pending_work()` | 23,842 | 0.30 | 12.6 |
| 10 | `dashboard_orders_by_status()` | 24,064 | 0.25 | 14.6 |
| 11 | Retailer order history | 80,058 | 0.06 | 6.5 |
| 12 | `current_tenant_id()` | 2,200,747 | 0.002 | 1.8 |
| 13–15 | Dashboard internals, stock card | | ≤ 0.17 | |

Review findings:
1. **The credit check's maximum is lock waiting, not slow work.** The workload sends every credit check for a tenant to the same retailer. With 32 clients, sessions queue on that retailer's `retailer_balances` row (`FOR UPDATE`). This is the intended serialisation (design 5.2), also verified by `database/scripts/concurrency.sh`.
   - In production a queue only forms when the same retailer submits at the same moment.
   - No change was made. The backend should keep the credit check as the last step before the order status update, so the lock is held only briefly.
2. **The RLS cost is negligible.** `current_tenant_id()` runs about 2.75 times per transaction at 2 µs per call, because policies use the `(SELECT core.current_tenant_id())` initplan form.
3. **The cache hit ratio is 99.9–100%.** The working set of 1.4 GB fits in memory. Production sizing must keep the hot set (balances, open orders, recent ledger months) in `shared_buffers` plus the OS cache.
4. **No index or setting migrations were needed.** Repeat this review at staging with real traffic shapes before Gate G4.

## 3. Concurrency (`database/scripts/concurrency.sh`)

| Test | Result |
|---|---|
| 32 clients × 60 reservations of the same two products, half passing them in reverse order | Every unit reserved exactly once; `available` = 0, nothing oversold; ledger reconciles; **0 deadlocks** (rows are locked in canonical order) |
| 20 clients × 5 submits for the same retailer, room for 5 orders under the limit | **Exactly 5 accepted**, 95 `ON_HOLD`; no double spend of credit |
| Order numbering under concurrency | No duplicate order numbers |
