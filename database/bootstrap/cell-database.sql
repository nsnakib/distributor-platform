-- Cell bootstrap, part 2: one application database (DB-0.02, DB-0.06).
-- Run as a superuser after cell-roles.sql. Idempotent. psql variable: db_name.
-- Everything inside the database (schema, tables, grants) is created by Flyway as migrator.

\set ON_ERROR_STOP on

SELECT format('CREATE DATABASE %I OWNER migrator ENCODING ''UTF8'' TEMPLATE template0', :'db_name')
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = :'db_name')
\gexec

SELECT format('REVOKE ALL ON DATABASE %I FROM PUBLIC', :'db_name') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO app, outbox_relay, maintenance, platform_console', :'db_name') \gexec
SELECT format('ALTER DATABASE %I SET search_path = core, public', :'db_name') \gexec
SELECT format('ALTER DATABASE %I SET timezone = ''UTC''', :'db_name') \gexec

\connect :"db_name"

-- pg_stat_statements is not a trusted extension, so a superuser installs it (DB-0.06).
-- citext, pg_trgm and btree_gin are trusted and are created by migration V1 as migrator.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
GRANT pg_read_all_stats TO migrator;               -- lets the DB lead read pg_stat_statements (DB-9.01)

-- Nobody but migrator creates objects in public.
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
