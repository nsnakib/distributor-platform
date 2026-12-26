# Backup and restore (DB-9.03, design 10)

## Production setup

Terraform: `infra/terraform/modules/cell-database`.

| Item | Setting |
|---|---|
| Engine | RDS PostgreSQL 18, Multi-AZ (synchronous standby: RPO ≈ 0, RTO < 5 min on zone failure) |
| Backups | Automated backups with 30-day PITR retention, encrypted with the per-cell KMS key; deletion protection on; final snapshot on delete |
| Storage | gp3, encrypted, autoscaling up to a maximum |
| Parameters | `shared_preload_libraries=pg_stat_statements`, `pg_stat_statements.track=all`, `log_min_duration_statement=500`, `log_lock_waits=on`, `rds.force_ssl=1`, `max_connections` set in the module |
| Alarms | CPU > 80%, free storage < 15%, freeable memory, replica lag > 30 s, connections > 80% of budget, read/write latency |
| Second copy | Cross-region automated backup replication within the same jurisdiction (GA target; module flag `cross_region_backup_region`) |
| Non-AWS cell (D10) | pgBackRest to S3-compatible storage with the same 30-day retention |

## PITR restore (production)

1. **Declare the incident.** Agree the target time (UTC), which must be before the damage. Freeze writes if the damage is ongoing by setting the tenant(s) `writes_frozen_until`, or scale the API to 0 for a cell-wide event.
2. **Restore to a new instance.** Never restore in place.
   ```bash
   aws rds restore-db-instance-to-point-in-time \
     --source-db-instance-identifier <cell>-db --target-db-instance-identifier <cell>-db-restore-<yyyymmdd> \
     --restore-time <UTC ISO time> --db-parameter-group-name <cell>-pg18 --db-subnet-group-name <cell>-db \
     --vpc-security-group-ids <sg> --multi-az --copy-tags-to-snapshot
   ```
   The parameter group must match the primary. A restored instance needs `max_connections` (and the other `max_*` settings) at least as high as the source; the local drill hit exactly this error.
3. **Verify** on the restored instance:
   - `SELECT cardinality(core.schema_guard_problems());` must be 0.
   - Run `database/scripts/verify_tenants.sql`. Every tenant must reconcile.
   - Run the isolation suite against a staging copy if the schema changed since the last run.
   - Spot-check the last good business records near the target time.
4. **Choose one:**
   - **Whole cell:** point the cell's connection secret at the restored instance, then restart the API and workers. Keep the old instance stopped (not deleted) for 7 days.
   - **Single tenant (preferred, design 10):** never roll back the whole cell for one tenant.
     1. Extract that tenant's rows by `tenant_id` from the restored instance.
     2. Compare them with the live data.
     3. Apply a reviewed repair script as `migrator`. Ledgers are corrected with compensating entries, never edits.
5. **Record** the incident, the target time, the restore duration and the verification output in the incident log.

## Quarterly restore drill

Production/staging: run steps 2–3 against a scratch instance and record the time. The target is under 1 hour.

Local rehearsal:

```bash
database/scripts/restore_drill.sh distributor_perf
```

The script:
- takes a base backup
- writes a marker row, takes the target time, then drops a table and inserts a later row
- restores into a fresh PostgreSQL container by replaying archived WAL to the target time
- checks that the marker is present, the later row is absent and the dropped table is back
- checks that the schema guards are clean and that all 100 tenants reconcile

| Date | Data | Result | Time |
|---|---|---|---|
| 2026-12-16 | 1.4 GB, 100 synthetic tenants | PASSED (all checks; 100 tenants reconcile) | **39 s** end to end (base backup 14 s, WAL replay and promote 22 s) |

## Logical safety net

A nightly `pg_dump --schema-only` to the cell bucket, used for diffing. Data is covered by PITR.
