# Ledger partitioning and read replica (DB-9.04)

## When

Partition `stock_movements`, `receivable_entries`, `order_status_history` and `audit_log` when either of these happens first:
- any one of them passes about **50 M rows**
- the cell enters stage 2 (D14)

Check monthly:

```sql
SELECT relname, n_live_tup FROM pg_stat_user_tables
 WHERE relname IN ('stock_movements','receivable_entries','order_status_history','audit_log');
```

## What the conversion does (`database/runbooks/partition_ledger.sql`)

1. **validate** (online, no write block)
   - Adds a `CHECK (created_at < cutover) NOT VALID` constraint, then runs `VALIDATE`.
   - `cutover` is the first day of a future month.
2. **swap** (one short transaction, `lock_timeout` 5 s; retry if it times out)
   1. Create the partitioned parent with `LIKE ... INCLUDING ALL`.
   2. Rename the old table to `<table>_legacy` and the new one to `<table>`.
   3. `ATTACH PARTITION <table>_legacy FOR VALUES FROM (MINVALUE) TO (cutover)`. The attach needs no scan because of the validated CHECK.
   4. Create monthly partitions ahead of time.
   5. Re-apply RLS (`apply_tenant_rls`), the append-only rules (`make_append_only`), and grants.
   6. Revoke all direct `app` access on every partition and enable RLS on it.

Run:

```bash
docker compose exec -T postgres psql -U migrator -d <db> -v table=stock_movements -v cutover=2027-07-01 -v step=validate -f - < database/runbooks/partition_ledger.sql
# then, in a low-traffic window:
... -v step=swap ...
```

**In production, ship each step as a Flyway migration** (`V<n>__partition_<table>_validate.sql`, then `V<n+1>__partition_<table>_swap.sql`, with the body of the matching step). That keeps every cell on the same schema history, and `afterMigrate` runs the guards. The psql form above is for rehearsals.

Afterwards:
- **Daily:** run `SELECT core.ensure_monthly_partitions('core.stock_movements', 3);` as `maintenance` for each ledger. Schedule it through ShedLock.
- **After every partition change:** run Flyway `validate`. The `afterMigrate` schema guards verify RLS, the append-only triggers and partition privileges.

## Rehearsal

Run `database/scripts/rehearse_partitioning.sh` on a copy before production. It:
- builds the fixture
- converts all four ledgers
- creates partitions as `maintenance`
- proves `app` cannot read a partition directly
- re-runs the ledger, receivables, isolation, schema-guard and purge tests

Last result: **PASSED**, with 22 partitions across 4 ledgers.

## Security rule (found in rehearsal)

**New partitions inherit the schema's default privileges (DML for `app`) but not the parent's RLS.** A partition queried directly would therefore bypass tenant isolation.
- `ensure_monthly_partitions` and the runbook revoke `app` on each partition and enable RLS on it.
- Schema guard 8 fails the migration if any partition is readable by `app` or lacks RLS.
- Never create partitions by hand without doing the same.

## Archiving (24 months, design 9.2)

1. The backend `TenantJobRunner` exports each tenant-month to object storage and inserts a row into `core.partition_archive_manifests`.
2. `maintenance` calls `core.detach_archived_partition(table, month)`. It refuses unless the manifest exists and the partition is older than 24 months.
3. Drop the detached table after the archive checksum is verified.

## Read replica routing (stage 2, design 8.6)

- **Provisioning:** add one replica in the same region (Terraform `replica_count = 1`). It inherits the roles, RLS and parameter group.
- **Routing:**
  - The backend uses an `AbstractRoutingDataSource`. Methods annotated `@ReadReplica` go to the replica: dashboards, reports, CSV exports, the reconciliation first pass and tenant export.
  - Any read in a request that has written stays on the primary.
  - Tenant context is set the same way on the replica.
- **Lag:** expose `now() - pg_last_xact_replay_timestamp()` as a metric. If lag exceeds 30 s, dashboards fall back to the primary and exports are refused with retry. Alert when lag stays above 30 s for 5 minutes.
- **Query-function rule:** these are read-only and safe on the replica:
  - `dashboard_*`
  - `retailer_statement`
  - `stock_accuracy`
  - all `*_reconciliation` functions

  These must stay on the primary:
  - `credit_check` (takes a row lock)
  - `next_document_number` (writes)
  - `find_possible_duplicate` (must see the latest writes)
