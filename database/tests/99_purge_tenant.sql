-- Design 9.3: core.purge_tenant removes every row of one tenant (ledgers included) and nothing else.
-- Runs last: it deletes tenant B of the fixture.
\set ON_ERROR_STOP on
GRANT USAGE ON SCHEMA test_support TO migrator;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA test_support TO migrator;
GRANT SELECT ON ALL TABLES IN SCHEMA test_support TO migrator;

-- Row counts per tenant over every tenant table, taken by the owner (RLS does not apply to it).
CREATE FUNCTION test_support.tenant_rows(t uuid) RETURNS TABLE (rel text, n bigint) LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  FOR r IN SELECT c.oid::regclass AS c FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
            WHERE s.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
              AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id') LOOP
    rel := r.c::text;
    EXECUTE format('SELECT count(*) FROM %s WHERE tenant_id = $1', r.c) INTO n USING t;
    RETURN NEXT;
  END LOOP;
END $$;
CREATE TABLE test_support.before_a AS SELECT * FROM test_support.tenant_rows(test_support.tenant_a());
SELECT test_support.ok((SELECT count(*) FROM test_support.tenant_rows(test_support.tenant_b()) WHERE n > 0) >= 40,
  'fixture: tenant B has rows in at least 40 tables before the purge');

SELECT test_support.ok(has_function_privilege('app', 'core.purge_tenant(uuid,text,text,text,int)', 'EXECUTE') IS FALSE,
  'app cannot execute purge_tenant');
SELECT test_support.ok(has_function_privilege('maintenance', 'core.purge_tenant(uuid,text,text,text,int)', 'EXECUTE') IS FALSE,
  'maintenance cannot execute purge_tenant');

SET ROLE migrator;
SELECT test_support.throws($$CALL core.purge_tenant(test_support.tenant_b(), 'tenant-b', 'alice', 'bob')$$, '23514',
  'refused while the tenant is not CLOSED');
RESET ROLE;
UPDATE core.tenants SET status = 'CLOSED', closed_at = now() - interval '5 days' WHERE id = test_support.tenant_b();
SET ROLE migrator;
SELECT test_support.throws($$CALL core.purge_tenant(test_support.tenant_b(), 'tenant-b', 'alice', 'bob')$$,
  '23514', 'refused inside the 30-day grace period');
RESET ROLE;
UPDATE core.tenants SET closed_at = now() - interval '31 days' WHERE id = test_support.tenant_b();
SET ROLE migrator;
SELECT test_support.throws($$CALL core.purge_tenant(test_support.tenant_b(), 'wrong-subdomain', 'alice', 'bob')$$, '23514',
  'refused when the confirmation subdomain does not match');
SELECT test_support.throws($$CALL core.purge_tenant(test_support.tenant_b(), 'tenant-b', 'alice', 'Alice')$$,
  '23514', 'refused without two different approvers');
RESET ROLE;
SET ROLE app;
SELECT test_support.throws($$CALL core.purge_tenant(test_support.tenant_b(), 'x', 'alice', 'bob')$$, '42501', 'app is refused');
RESET ROLE;

-- The real purge, small batches so the batching loop is exercised.
SELECT subdomain AS b_sub FROM core.tenants WHERE id = test_support.tenant_b() \gset
SET ROLE migrator;
CALL core.purge_tenant(test_support.tenant_b(), :'b_sub', 'alice', 'bob', 100);
SELECT test_support.ok(current_setting('app.purge_tenant', true) IS NULL OR current_setting('app.purge_tenant', true) = '',
  'the purge flag does not survive the procedure');
RESET ROLE;

SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM test_support.tenant_rows(test_support.tenant_b()) WHERE n > 0),
  'every tenant table (ledgers and partitions included) is empty for tenant B');
SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM core.tenants WHERE id = test_support.tenant_b()), 'tenant B row deleted');
SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM test_support.before_a b JOIN test_support.tenant_rows(test_support.tenant_a()) a USING (rel)
                                    WHERE a.n <> b.n), 'tenant A is untouched (same row count in every table)');
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', test_support.tenant_a()::text, true);
SELECT test_support.ok((SELECT count(*) FROM core.stock_reconciliation()) = 0 AND (SELECT count(*) FROM core.receivable_reconciliation()) = 0,
  'tenant A still reconciles after the purge');
ROLLBACK;
