#!/usr/bin/env bash
# DB-9.03 / design 10: point-in-time restore drill, timed against the 1-hour single-cell RTO.
#   1. base backup of the running cell (pg_basebackup; WAL is archived continuously by archive_command)
#   2. a marker row is written, the recovery target time is taken, then a "bad" change is made
#   3. a fresh PostgreSQL instance (separate container) restores the base backup and replays archived WAL
#      up to the target time, then promotes
#   4. checks on the restored instance: marker present, bad change absent, schema guards clean,
#      every tenant reconciles (stock, reservations, receivables)
# Usage: database/scripts/restore_drill.sh [db]          (default distributor_perf; needs docker compose up -d postgres)
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${1:-distributor_perf}"
VOLUME="$(docker volume ls -q | grep -E '(^|_)pgdata$' | head -1)"
DRILL=/var/lib/postgresql/drill
NAME=pitr-drill
PSQL=(docker compose exec -T postgres psql -X -q -At -v ON_ERROR_STOP=1 -U postgres)
start=$(date +%s)
log() { printf '[%4ss] %s\n' "$(( $(date +%s) - start ))" "$*"; }
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; docker compose exec -T postgres rm -rf "$DRILL" || true; }
trap cleanup EXIT

[[ "$("${PSQL[@]}" -d postgres -c "SHOW archive_mode")" == on ]] || { echo "archive_mode is off: docker compose up -d postgres"; exit 1; }
cleanup

log "base backup (pg_basebackup, $("${PSQL[@]}" -d postgres -c "SELECT pg_size_pretty(sum(pg_database_size(oid))) FROM pg_database"))"
docker compose exec -T -u postgres postgres pg_basebackup -U postgres -D "$DRILL/base" -X stream -c fast --no-sync

log "marker row, recovery target, then a destructive change after the target"
"${PSQL[@]}" -d "$DB" -c "DROP TABLE IF EXISTS public.drill_marker, public.drill_victim" \
  -c "CREATE TABLE public.drill_marker (id int PRIMARY KEY, note text)" \
  -c "CREATE TABLE public.drill_victim AS SELECT g AS id FROM generate_series(1, 1000) g" \
  -c "INSERT INTO public.drill_marker VALUES (1, 'before target')"
sleep 1
TARGET="$("${PSQL[@]}" -d postgres -c "SELECT now()")"
sleep 1
"${PSQL[@]}" -d "$DB" -c "INSERT INTO public.drill_marker VALUES (2, 'after target (must not be restored)')" \
  -c "DROP TABLE public.drill_victim"                                       # the "accident" PITR must undo
"${PSQL[@]}" -d postgres -c "SELECT pg_switch_wal()" >/dev/null           # close the WAL segment so it is archived
sleep 3
log "target time: $TARGET"

log "restore: fresh instance, replay archived WAL to the target, promote"
docker compose exec -T -u postgres postgres bash -c "
  cp -a $DRILL/base $DRILL/restore && chmod 700 $DRILL/restore
  cat >> $DRILL/restore/postgresql.auto.conf <<EOF
restore_command = 'cp /var/lib/postgresql/wal_archive/%f %p'
recovery_target_time = '$TARGET'
recovery_target_action = 'promote'
archive_mode = off
# A recovering standby/PITR target must have these at least as high as the primary (max_connections 200),
# and pg_stat_statements must load like on the primary.
max_connections = 200
shared_preload_libraries = 'pg_stat_statements'
EOF
  touch $DRILL/restore/recovery.signal"
docker run -d --name "$NAME" -v "$VOLUME":/var/lib/postgresql -e PGDATA="$DRILL/restore" -u postgres postgres:18 >/dev/null
for _ in $(seq 1 600); do
  if [[ "$(docker inspect -f '{{.State.Running}}' "$NAME")" != true ]]; then docker logs "$NAME" 2>&1 | tail -8; echo "restored instance exited"; exit 1; fi
  if docker exec "$NAME" psql -X -At -U postgres -d postgres -c "SELECT NOT pg_is_in_recovery()" 2>/dev/null | grep -q t; then break; fi
  sleep 1
done
log "restored instance promoted"

R=(docker exec -i "$NAME" psql -X -q -At -v ON_ERROR_STOP=1 -U postgres -d "$DB")
fail=0
check() { if [[ "$2" == "$3" ]]; then echo "  ok   - $1"; else echo "  FAIL - $1 (got '$2', want '$3')"; fail=1; fi; }
check "marker written before the target is present" "$("${R[@]}" -c "SELECT count(*) FROM public.drill_marker WHERE id = 1")" 1
check "row written after the target is absent"      "$("${R[@]}" -c "SELECT count(*) FROM public.drill_marker WHERE id = 2")" 0
check "table dropped after the target is back"      "$("${R[@]}" -c "SELECT count(*) FROM public.drill_victim")" 1000
check "schema guards report no problems"            "$("${R[@]}" -c "SELECT coalesce(cardinality(core.schema_guard_problems()), 0)")" 0
log "reconciliation of every tenant on the restored copy"
"${R[@]}" < database/scripts/verify_tenants.sql 2>&1 | tail -4
log "drill finished"

# Undo the drill's damage on the live dev database.
"${PSQL[@]}" -d "$DB" -c "DROP TABLE IF EXISTS public.drill_marker, public.drill_victim" >/dev/null
total=$(( $(date +%s) - start ))
echo "== RESTORE DRILL $([[ $fail == 0 ]] && echo PASSED || echo FAILED): ${total}s end to end (target: under 3600s)"
exit $fail
