# Database (PostgreSQL 18)

## Layout

| Path | What |
|---|---|
| `backend/src/main/resources/db/migration/` | Flyway migrations: `V1`–`V19` (schema), `R__query_functions.sql` (query functions), `afterMigrate__schema_guards.sql` (fails the migration if a rule is broken) |
| `database/bootstrap/` | Roles and database creation per cell; runs before Flyway (`docker-init.sh` locally) |
| `database/tests/` | SQL test suite: RLS, constraints, ledgers, workflows, cross-tenant isolation over every table, tenant purge |
| `database/tests/concurrency/` | pgbench race tests (stock reservation, credit check) |
| `database/seed/synthetic_tenants.sql` | Synthetic data generator (100 tenants by default) |
| `database/perf/` | Hot-query EXPLAIN suite and the mixed pgbench workload |
| `database/runbooks/` | Partitioning, backup/restore, connection budget (plus the partition conversion SQL) |
| `database/reports/` | Performance report and raw outputs |
| `infra/terraform/modules/cell-database/` | Production database (RDS, Multi-AZ, PITR, alarms) |

## Commands (`docker compose up -d` first)

| Command | What it proves | Time |
|---|---|---|
| `database/scripts/test.sh [regex]` | Fresh DB, all migrations, 12 test files | ~1 min |
| `database/scripts/concurrency.sh` | No oversell or deadlock; credit serialised per retailer | ~30 s |
| `database/scripts/rehearse_partitioning.sh` | Ledger partition conversion and re-tests | ~1 min |
| `database/scripts/seed.sh [db] [-v tenants=N ...]` | Builds `distributor_perf` with synthetic data and reconciles every tenant | ~3 min |
| `database/scripts/perf.sh [db] [clients] [secs]` | 26 hot queries vs targets, pgbench load, top-20 statements | ~2 min |
| `database/scripts/restore_drill.sh [db]` | PITR restore into a fresh instance, verified and timed | ~1 min |

Flyway alone: `FLYWAY_DB=distributor docker compose run --rm flyway migrate`.

## Rules every change must keep (enforced by the schema guards and tests)

1. **Tenant tables:**
   - Every tenant table has `tenant_id`, RLS with the `tenant_isolation` policy, `UNIQUE (tenant_id, id)`, and tenant-composite foreign keys.
   - Every foreign key is covered by an index.
2. **Ledgers are append-only:** `stock_movements`, `receivable_entries`, `order_status_history` and `audit_log`.
   - Correct mistakes with compensating entries.
   - Write each ledger row and its summary balance in the same transaction.
3. **`app` connects with the tenant set per transaction:** `set_config('app.tenant_id', ?, true)`. With no tenant set, every tenant table reads as empty.
4. **Partitions are never directly accessible to `app`.**
5. **Migrations are expand/contract only.** Never edit an applied migration (Flyway validates checksums).

## Notes for the backend

- **Don't insert `retailer_balances`.** A trigger creates the row with the retailer.
- **Value lists follow the API contract:**
  - payment methods: CASH, CHEQUE, BANK_TRANSFER, MOBILE_WALLET
  - delivery failure reasons: SHOP_CLOSED, RETAILER_REFUSED, NO_PAYMENT, ADDRESS_NOT_FOUND, VEHICLE_ISSUE, OTHER
  - adjustment reasons: CYCLE_COUNT, DAMAGED, EXPIRED, LOST, FOUND, OTHER
- **Lock stock balance rows in (warehouse_id, product_id) order.** `credit_check()` takes the retailer balance lock; call it last before the status change.
- **Pools:** HikariCP 10 per API instance and 5 per worker, `autoCommit=false` (`runbooks/connection-budget.md`).
