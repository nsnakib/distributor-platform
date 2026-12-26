-- DB-0.05 / DB-0.06: tenant context fails closed; extensions present; roles are safe.
\set ON_ERROR_STOP on
SET client_min_messages = notice;

-- Extensions (DB-0.06)
SELECT test_support.ok(
  (SELECT count(*) FROM pg_extension WHERE extname IN ('citext','pg_trgm','btree_gin','pg_stat_statements')) = 4,
  'extensions citext, pg_trgm, btree_gin, pg_stat_statements installed');

-- Roles: no superuser, no BYPASSRLS, app does not own anything (DB-0.02)
SELECT test_support.ok(
  NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname IN ('migrator','app','outbox_relay','maintenance','platform_console')
              AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb)),
  'application roles are not superuser, BYPASSRLS, CREATEROLE or CREATEDB');
SELECT test_support.ok(
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'core' AND pg_get_userbyid(c.relowner) <> 'migrator'),
  'every object in core is owned by migrator');
SELECT test_support.ok(
  (SELECT setconfig @> ARRAY['statement_timeout=5s','idle_in_transaction_session_timeout=30s']
     FROM pg_db_role_setting s JOIN pg_roles r ON r.oid = s.setrole WHERE r.rolname = 'app' AND s.setdatabase = 0),
  'app has statement_timeout 5s and idle_in_transaction_session_timeout 30s');

-- Seed two tenants as the owner (owner is not subject to RLS).
INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency, status)
VALUES (test_support.tenant_a(), 'Tenant A', 'tenant-a', 'BD', 'ap-south-1', 'ap-south-1-c1', 'Asia/Dhaka', 'BDT', 'ACTIVE'),
       (test_support.tenant_b(), 'Tenant B', 'tenant-b', 'BD', 'ap-south-1', 'ap-south-1-c1', 'Asia/Dhaka', 'BDT', 'ACTIVE');

-- Missing app.tenant_id returns no rows and allows no insert (fail closed)
BEGIN;
SET LOCAL ROLE app;
SELECT test_support.ok(core.current_tenant_id() IS NULL, 'current_tenant_id() is NULL when app.tenant_id is unset');
SELECT test_support.ok((SELECT count(*) FROM core.tenants) = 0, 'no tenant context -> tenants returns no rows');
SELECT test_support.throws(
  $$INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency)
    VALUES ('0190a000-0000-7000-8000-0000000000cc', 'X', 'xx-tenant', 'BD', 'r', 'c', 'Asia/Dhaka', 'BDT')$$,
  '42501', 'no tenant context -> insert refused by RLS');
ROLLBACK;

-- Empty string behaves like unset
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', '', true);
SELECT test_support.ok((SELECT count(*) FROM core.tenants) = 0, 'empty app.tenant_id -> no rows');
ROLLBACK;

-- Tenant A sees only itself, cannot update tenant B, cannot delete
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', test_support.tenant_a()::text, true);
SELECT test_support.ok((SELECT array_agg(subdomain::text) FROM core.tenants) = ARRAY['tenant-a'], 'tenant A sees only its own tenants row');
UPDATE core.tenants SET name = 'hacked' WHERE id = test_support.tenant_b();
SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM core.tenants WHERE name = 'hacked'), 'tenant A update of tenant B touches nothing');
SELECT test_support.throws($$DELETE FROM core.tenants$$, '42501', 'app cannot DELETE tenants');
ROLLBACK;

-- Context is transaction-local: it does not leak to the next transaction on the same connection
BEGIN;
SELECT set_config('app.tenant_id', test_support.tenant_a()::text, true);
COMMIT;
SELECT test_support.ok(core.current_tenant_id() IS NULL, 'tenant context does not survive COMMIT (safe with pooling)');

-- Admin console reads every tenant, writes none
BEGIN;
SET LOCAL ROLE platform_console;
SELECT test_support.ok((SELECT count(*) FROM core.tenants) = 2, 'platform_console reads all tenants');
SELECT test_support.throws($$UPDATE core.tenants SET name = 'x'$$, '42501', 'platform_console cannot update tenants');
ROLLBACK;

-- Constraints on tenants
SELECT test_support.throws(
  $$INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency)
    VALUES (uuidv7(), 'Bad', 'Bad_Sub', 'BD', 'r', 'c', 'Asia/Dhaka', 'BDT')$$, '23514', 'invalid subdomain rejected');
SELECT test_support.throws(
  $$INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency)
    VALUES (uuidv7(), 'Dup', 'TENANT-A', 'BD', 'r', 'c', 'Asia/Dhaka', 'BDT')$$, '23505', 'subdomain unique, case-insensitive');
SELECT test_support.throws(
  $$UPDATE core.tenants SET status = 'CLOSED' WHERE id = test_support.tenant_a()$$, '23514', 'CLOSED requires closed_at');
