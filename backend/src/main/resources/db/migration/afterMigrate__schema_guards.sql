-- Flyway afterMigrate callback (DB-1.05, design 4.3, 7.1): fails the deployment when a migration
-- forgot a tenant-safety rule. Runs as migrator after every `flyway migrate`, even with nothing to apply.
-- The checks live in core.schema_guard_problems() so the test suite can call them too.
CREATE OR REPLACE FUNCTION core.schema_guard_problems() RETURNS text[]
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
DECLARE
  problems text[] := '{}';
  r record;
BEGIN
  -- 1. Every core table with tenant_id has RLS enabled and the tenant_isolation policy for app.
  FOR r IN
    SELECT c.relname, c.relrowsecurity,
           EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid AND p.polname = 'tenant_isolation') AS has_policy
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
  LOOP
    IF NOT r.relrowsecurity THEN problems := problems || format('%s: RLS not enabled', r.relname); END IF;
    IF NOT r.has_policy THEN problems := problems || format('%s: no tenant_isolation policy', r.relname); END IF;
  END LOOP;

  -- 2. Only allow-listed tables may lack tenant_id (D61).
  FOR r IN
    SELECT c.relname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
       AND c.relname NOT IN ('tenants','platform_admins','shedlock','ledger_tables','partition_archive_manifests','flyway_schema_history')
       AND NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
  LOOP
    problems := problems || format('%s: table without tenant_id is not allow-listed (D61)', r.relname);
  END LOOP;

  -- 3. Tenant tables with a single-column id have UNIQUE (tenant_id, id): the composite-FK target (design P2).
  FOR r IN
    SELECT c.relname
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)
       AND EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'p'
                     AND k.conkey = ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid = c.oid AND attname = 'id')])
       AND NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'u'
                     AND k.conname = 'uq_' || c.relname || '_tenant_id_id')
  LOOP
    problems := problems || format('%s: missing uq_%s_tenant_id_id', r.relname, r.relname);
  END LOOP;

  -- 4. Foreign keys between tenant tables are composite and start with tenant_id (design P2).
  FOR r IN
    SELECT k.conname, c.relname
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
      JOIN pg_class f ON f.oid = k.confrelid
     WHERE n.nspname = 'core' AND k.contype = 'f' AND f.relname <> 'tenants'
       AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
       AND (SELECT attname FROM pg_attribute WHERE attrelid = c.oid AND attnum = k.conkey[1]) <> 'tenant_id'
  LOOP
    problems := problems || format('%s.%s: foreign key is not tenant-composite', r.relname, r.conname);
  END LOOP;

  -- 5. Every foreign key is covered by an index whose leading columns are the FK columns.
  FOR r IN
    SELECT k.conname, c.relname
      FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'core' AND k.contype = 'f'
       AND NOT EXISTS (
         SELECT 1 FROM pg_index i
          WHERE i.indrelid = k.conrelid
            AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] @> k.conkey
            AND (i.indkey::int2[])[0:cardinality(k.conkey) - 1] <@ k.conkey)
  LOOP
    problems := problems || format('%s.%s: foreign key not covered by an index', r.relname, r.conname);
  END LOOP;

  -- 6. Registered ledgers: append-only triggers present and app holds no UPDATE/DELETE/TRUNCATE.
  FOR r IN SELECT table_name FROM core.ledger_tables LOOP
    IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
         WHERE c.relname = r.table_name AND c.relnamespace = 'core'::regnamespace
           AND t.tgfoid = 'core.forbid_ledger_mutation()'::regprocedure) < 2 THEN
      problems := problems || format('%s: append-only triggers missing', r.table_name);
    END IF;
    IF has_table_privilege('app', 'core.' || r.table_name, 'UPDATE')
       OR has_table_privilege('app', 'core.' || r.table_name, 'DELETE')
       OR has_table_privilege('app', 'core.' || r.table_name, 'TRUNCATE') THEN
      problems := problems || format('%s: app may modify a ledger', r.table_name);
    END IF;
  END LOOP;

  -- 7. app never owns anything and never has access to platform_admins.
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'core' AND pg_get_userbyid(c.relowner) <> 'migrator') THEN
    problems := problems || 'an object in core is not owned by migrator'::text;
  END IF;
  IF to_regclass('core.platform_admins') IS NOT NULL
     AND has_table_privilege('app', 'core.platform_admins', 'SELECT') THEN
    problems := problems || 'app can read platform_admins'::text;
  END IF;

  -- 8. Partitions are reachable only through their parent: app holds no direct privilege and RLS is on.
  FOR r IN
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'core' AND c.relispartition AND c.relkind IN ('r','p')
       AND (has_table_privilege('app', c.oid, 'SELECT') OR has_table_privilege('app', c.oid, 'INSERT')
            OR has_table_privilege('app', c.oid, 'UPDATE') OR has_table_privilege('app', c.oid, 'DELETE')
            OR NOT c.relrowsecurity)
  LOOP
    problems := problems || format('%s: partition directly accessible to app or without RLS', r.relname);
  END LOOP;

  RETURN problems;
END $$;

DO $$
DECLARE
  problems text[] := core.schema_guard_problems();
BEGIN
  IF cardinality(problems) > 0 THEN
    RAISE EXCEPTION E'schema guard failed (% problems):\n  %', cardinality(problems), array_to_string(problems, E'\n  ');
  END IF;
END $$;
