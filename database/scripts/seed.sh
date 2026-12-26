#!/usr/bin/env bash
# Seed synthetic tenants (DB-2.06) into a database (default: distributor_perf, rebuilt from scratch).
# Usage: database/scripts/seed.sh [db_name] [psql -v overrides...]
#   database/scripts/seed.sh distributor_perf -v tenants=100 -v orders_per_day=200
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${1:-distributor_perf}"; shift || true

docker compose exec -T postgres psql -q -X -U postgres -d postgres -c "DROP DATABASE IF EXISTS $DB WITH (FORCE)" >/dev/null
docker compose exec -T -e PGOPTIONS='-c client_min_messages=warning' postgres \
  psql -q -X -v ON_ERROR_STOP=1 -U postgres -d postgres -v db_name="$DB" -f /bootstrap/cell-database.sql >/dev/null
FLYWAY_DB=$DB docker compose run --rm -T flyway migrate -outputType=json >/dev/null
time docker compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U postgres -d "$DB" "$@" < database/seed/synthetic_tenants.sql
docker compose exec -T postgres psql -X -q -U postgres -d "$DB" < database/scripts/verify_tenants.sql
