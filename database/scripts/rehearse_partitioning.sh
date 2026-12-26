#!/usr/bin/env bash
# DB-9.04 rehearsal: build the test database with the fixture, convert all four ledgers to monthly
# partitions with runbooks/partition_ledger.sql, then re-run guards, ledger, delivery and isolation tests.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=distributor_test
PSQL=(docker compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1)

database/scripts/test.sh "^(00|01|05)_" >/dev/null
echo "== fixture loaded; converting ledgers"
CUTOVER=$(date -d "$(date +%Y-%m-01) +1 month" +%Y-%m-%d)
for t in stock_movements receivable_entries audit_log order_status_history; do
  out=$("${PSQL[@]}" -U postgres -d "$DB" -c "SET ROLE migrator" \
    -v table="$t" -v cutover="$CUTOVER" -f - < database/runbooks/partition_ledger.sql 2>&1) || { echo "$out"; exit 1; }
  echo "$out" | grep -E "NOTICE|ERROR" || true
done
"${PSQL[@]}" -U postgres -d "$DB" -c "SET ROLE maintenance; SELECT core.ensure_monthly_partitions('core.stock_movements', 6) AS created"
"${PSQL[@]}" -U postgres -d "$DB" -At -c "SELECT count(*) || ' partitions across 4 ledgers' FROM pg_inherits i JOIN pg_class p ON p.oid = i.inhparent WHERE p.relname IN ('stock_movements','receivable_entries','audit_log','order_status_history')"
direct=$("${PSQL[@]}" -U postgres -d "$DB" -c "SET ROLE app; SELECT count(*) FROM core.stock_movements_legacy" 2>&1 || true)
[[ "$direct" == *"permission denied"* ]] && echo "ok - app cannot read a partition directly" || { echo "FAIL: partition readable by app"; exit 1; }
for f in 02_schema_guards 30_orders_receivables 40_inventory_ledger 70_receivables_control_portal 90_cross_tenant_isolation 99_purge_tenant; do
  echo "== $f (on partitioned ledgers)"
  "${PSQL[@]}" -U postgres -d "$DB" < "database/tests/$f.sql" >/dev/null
done
echo "== PARTITIONING REHEARSAL PASSED"
