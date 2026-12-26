#!/usr/bin/env bash
# DB-3.05 / DB-7.02 / DB-9.01: hot-query EXPLAIN report + mixed pgbench workload + top-20 statements.
# Needs a seeded database (database/scripts/seed.sh). Usage: perf.sh [db] [clients] [seconds]
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${1:-distributor_perf}"; CLIENTS="${2:-32}"; SECS="${3:-60}"
APP_PW="${APP_PASSWORD:-app-local}"
PSQL=(docker compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$DB")
OUT=database/reports; mkdir -p "$OUT"

echo "== hot queries (EXPLAIN ANALYZE as app)"
"${PSQL[@]}" < database/perf/hot_queries.sql | tee "$OUT/hot-queries.txt" | tail -32
"${PSQL[@]}" < database/perf/workload_setup.sql
docker compose cp database/perf/workload.pgbench postgres:/tmp/workload.pgbench >/dev/null 2>&1
echo "== pgbench: $CLIENTS clients, ${SECS}s, mixed API workload across all tenants"
docker compose exec -T -e PGPASSWORD="$APP_PW" postgres \
  pgbench -h 127.0.0.1 -U app -d "$DB" -n -c "$CLIENTS" -j 4 -T "$SECS" -P 15 -f /tmp/workload.pgbench 2>&1 | tee "$OUT/pgbench.txt" | grep -vE "^pgbench \(|^progress" || true
echo "== top-20 statements (pg_stat_statements)"
"${PSQL[@]}" < database/perf/top_statements.sql | tee "$OUT/top-statements.txt"
