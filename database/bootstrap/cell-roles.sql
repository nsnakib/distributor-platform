-- Cell bootstrap, part 1: cluster roles (DB-0.02, D13, D62).
-- Roles are cluster objects with secrets, so they are created here (locally by docker-init.sh,
-- in a real cell by the Terraform bootstrap), never by Flyway. Run as a superuser / rds_superuser.
-- Idempotent. psql variables: migrator_pw, app_pw, outbox_relay_pw, maintenance_pw, platform_console_pw.
--
-- | Role             | Purpose                                   | Data access                         |
-- |------------------|-------------------------------------------|-------------------------------------|
-- | migrator         | Flyway (CI/CD only); owns schema core     | owner; RLS not forced on owner      |
-- | app              | API and workers                           | DML per table, always under RLS     |
-- | outbox_relay     | relay worker                              | outbox_events only, all tenants     |
-- | maintenance      | partition management, vacuum              | MAINTAIN on ledgers, no SELECT      |
-- | platform_console | admin console (admin.<domain>)            | platform_admins; SELECT on tenants  |
-- None is superuser, none has BYPASSRLS, none can create roles or databases.

\set ON_ERROR_STOP on

SELECT format('CREATE ROLE %I', r) AS stmt
  FROM unnest(ARRAY['migrator','app','outbox_relay','maintenance','platform_console']) AS r
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

ALTER ROLE migrator         LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'migrator_pw';
ALTER ROLE app              LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'app_pw';
ALTER ROLE outbox_relay     LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'outbox_relay_pw';
ALTER ROLE maintenance      LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'maintenance_pw';
ALTER ROLE platform_console LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD :'platform_console_pw';

-- Session guards (database design 4.1; DB-9.02). A runaway query or a forgotten open transaction
-- can never hold locks or connections for long.
ALTER ROLE app              SET statement_timeout = '5s';
ALTER ROLE app              SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE app              SET lock_timeout = '3s';
ALTER ROLE outbox_relay     SET statement_timeout = '5s';
ALTER ROLE outbox_relay     SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE platform_console SET statement_timeout = '5s';
ALTER ROLE platform_console SET idle_in_transaction_session_timeout = '30s';
ALTER ROLE maintenance      SET lock_timeout = '5s';
ALTER ROLE migrator         SET lock_timeout = '5s';   -- DDL gives up instead of queueing behind traffic

-- Connection limits per role (connection budget, database design 8.5; stage 1, max_connections 200).
ALTER ROLE app              CONNECTION LIMIT 120;
ALTER ROLE outbox_relay     CONNECTION LIMIT 4;
ALTER ROLE maintenance      CONNECTION LIMIT 2;
ALTER ROLE migrator         CONNECTION LIMIT 4;
ALTER ROLE platform_console CONNECTION LIMIT 4;
