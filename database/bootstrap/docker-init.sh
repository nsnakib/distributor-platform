#!/usr/bin/env bash
# Runs once, when the local Postgres volume is first created (docker-entrypoint-initdb.d).
# To re-run: docker compose down -v && docker compose up -d
set -euo pipefail

psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
  -v migrator_pw="$MIGRATOR_PASSWORD" -v app_pw="$APP_PASSWORD" \
  -v outbox_relay_pw="$OUTBOX_RELAY_PASSWORD" -v maintenance_pw="$MAINTENANCE_PASSWORD" \
  -v platform_console_pw="$PLATFORM_CONSOLE_PASSWORD" \
  -f /bootstrap/cell-roles.sql

psql -v ON_ERROR_STOP=1 --username postgres --dbname postgres \
  -v db_name="$DB_NAME" -f /bootstrap/cell-database.sql
