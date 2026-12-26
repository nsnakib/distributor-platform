#!/usr/bin/env bash
# Database test suite: builds a throwaway database from the bootstrap + every Flyway migration,
# then runs each database/tests/*.sql file (psql, stop on first error).
# Usage: database/scripts/test.sh [regex on test file names, e.g. "^(00|01|05)_"]     (needs: docker compose up -d postgres)
set -euo pipefail
cd "$(dirname "$0")/../.."

DB=distributor_test
PATTERN="${1:-}"
PSQL=(docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -X -q -U postgres)

echo "== fresh database $DB"
"${PSQL[@]}" -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null 2>&1
docker compose exec -T -e PGOPTIONS='-c client_min_messages=warning' postgres psql -v ON_ERROR_STOP=1 -X -q -U postgres -d postgres \
  -v db_name="$DB" -f /bootstrap/cell-database.sql >/dev/null

echo "== flyway migrate"
FLYWAY_DB=$DB docker compose run --rm -T flyway migrate -outputType=json >/tmp/flyway-$$.json 2>&1 || {
  cat /tmp/flyway-$$.json; rm -f /tmp/flyway-$$.json; exit 1; }
grep -o '"migrationsExecuted": *[0-9]*' /tmp/flyway-$$.json || true
rm -f /tmp/flyway-$$.json

pass=0
for f in database/tests/*.sql; do
  [[ -n "$PATTERN" && ! "$(basename "$f")" =~ $PATTERN ]] && continue
  echo "== $(basename "$f")"
  docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -X -q -U postgres -d "$DB" < "$f" >/dev/null
  pass=$((pass + 1))
done
echo "== ALL PASSED ($pass test files)"
