#!/usr/bin/env bash
# Concurrency tests: many parallel app sessions run the stock and credit protocols at once.
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=distributor_test
APP_PW="${APP_PASSWORD:-app-local}"
PSQL=(docker compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$DB")

database/scripts/test.sh "^(00|01|05)_" >/dev/null 2>&1
"${PSQL[@]}" < database/tests/concurrency/setup.sql >/dev/null
for f in reserve submit; do
  docker compose cp "database/tests/concurrency/$f.pgbench" "postgres:/tmp/$f.pgbench" >/dev/null 2>&1
done

echo "== stock race: 32 clients x 60 reservations of the same two products (mixed order)"
docker compose exec -T -e PGPASSWORD="$APP_PW" postgres \
  pgbench -h 127.0.0.1 -U app -d "$DB" -n -c 32 -j 4 -t 60 -f /tmp/reserve.pgbench 2>&1 | grep -E "transactions actually|failed|latency average|tps"
echo "== credit race: 20 clients x 5 submits for the same retailer"
docker compose exec -T -e PGPASSWORD="$APP_PW" postgres \
  pgbench -h 127.0.0.1 -U app -d "$DB" -n -c 20 -j 4 -t 5 -f /tmp/submit.pgbench 2>&1 | grep -E "transactions actually|failed|latency average|tps"
"${PSQL[@]}" < database/tests/concurrency/verify.sql
echo "== CONCURRENCY TESTS PASSED"
