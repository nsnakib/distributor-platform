-- DB-1.05: every tenant table has RLS enabled with the tenant policy; the guard catches omissions.
\set ON_ERROR_STOP on

SELECT test_support.ok(cardinality(core.schema_guard_problems()) = 0,
  'schema guards pass on the migrated schema: ' || array_to_string(core.schema_guard_problems(), '; '));

SELECT test_support.ok(
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'core' AND c.relkind IN ('r','p')
                 AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
                 AND NOT c.relrowsecurity),
  'every table with tenant_id has row level security enabled');

-- The guard must detect a table created without RLS, without the composite key and with a plain FK.
BEGIN;
SET LOCAL ROLE migrator;
CREATE TABLE core.zz_bad (id uuid PRIMARY KEY, tenant_id uuid NOT NULL, user_id uuid REFERENCES core.users (id));
SELECT test_support.ok(core.schema_guard_problems() @> ARRAY[
    'zz_bad: RLS not enabled', 'zz_bad: no tenant_isolation policy', 'zz_bad: missing uq_zz_bad_tenant_id_id'],
  'guard reports a tenant table without RLS, policy and composite key');
SELECT test_support.ok(EXISTS (SELECT 1 FROM unnest(core.schema_guard_problems()) p WHERE p LIKE 'zz_bad.%not tenant-composite'),
  'guard reports a non-composite foreign key between tenant tables');
SELECT test_support.ok(EXISTS (SELECT 1 FROM unnest(core.schema_guard_problems()) p WHERE p LIKE 'zz_bad.%not covered by an index'),
  'guard reports a foreign key without an index');
CREATE TABLE core.zz_no_tenant (id uuid PRIMARY KEY);
SELECT test_support.ok('zz_no_tenant: table without tenant_id is not allow-listed (D61)' = ANY (core.schema_guard_problems()),
  'guard reports a table without tenant_id');
ROLLBACK;

-- Ledgers: registered, triggers in place, app cannot change them (DB-4.02 extends the list).
SELECT test_support.ok((SELECT count(*) FROM core.ledger_tables) >= 1, 'ledger registry is populated');
