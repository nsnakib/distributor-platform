-- DB-1.06 / DB-8.02: generic cross-tenant suite over EVERY tenant table (new tables are covered
-- automatically; the fixture guarantees both tenants have rows in each).
-- As app with tenant X in context, hand-written SQL must not read, change, delete or create tenant Y's rows.
\set ON_ERROR_STOP on

DO $$
DECLARE
  me uuid; other uuid; r record; n bigint; cols text; payload text; checks int := 0;
BEGIN
  FOR me, other IN VALUES (test_support.tenant_a(), test_support.tenant_b()), (test_support.tenant_b(), test_support.tenant_a()) LOOP
    FOR r IN
      SELECT c.relname,
             has_table_privilege('app', c.oid, 'UPDATE') AS can_update,
             has_table_privilege('app', c.oid, 'DELETE') AS can_delete
        FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE ns.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
         AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
       ORDER BY c.relname
    LOOP
      -- A row of the other tenant, captured by the owner as JSON (app cannot read it).
      SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO cols
        FROM pg_attribute WHERE attrelid = ('core.' || r.relname)::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '';
      EXECUTE format('SELECT row_to_json(t)::text FROM (SELECT %s FROM core.%I WHERE tenant_id = $1 LIMIT 1) t', cols, r.relname)
        INTO payload USING other;

      SET LOCAL ROLE app;
      PERFORM set_config('app.tenant_id', me::text, true);

      -- 1. read: only own rows, and some own rows
      EXECUTE format('SELECT count(*) FROM core.%I WHERE tenant_id <> $1', r.relname) INTO n USING me;
      IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % leaks % foreign rows to tenant %', r.relname, n, me; END IF;
      EXECUTE format('SELECT count(*) FROM core.%I', r.relname) INTO n;
      IF n = 0 THEN RAISE EXCEPTION 'FAIL: % shows no own rows (fixture gap?)', r.relname; END IF;

      -- 2. update/delete of foreign rows touches nothing
      IF r.can_update THEN
        EXECUTE format('UPDATE core.%I SET tenant_id = tenant_id WHERE tenant_id = $1', r.relname) USING other;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % lets tenant % update % foreign rows', r.relname, me, n; END IF;
        -- 3. moving an own row into the other tenant is refused by the policy's WITH CHECK
        BEGIN
          EXECUTE format('UPDATE core.%I SET tenant_id = $1 WHERE tenant_id = $2', r.relname) USING other, me;
          RAISE EXCEPTION 'FAIL: % lets tenant % move rows to %', r.relname, me, other;
        EXCEPTION WHEN insufficient_privilege THEN NULL;
        END;
      END IF;
      IF r.can_delete THEN
        EXECUTE format('DELETE FROM core.%I WHERE tenant_id = $1', r.relname) USING other;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % lets tenant % delete % foreign rows', r.relname, me, n; END IF;
      END IF;

      -- 4. inserting a row for the other tenant is refused before any other constraint runs
      BEGIN
        EXECUTE format('INSERT INTO core.%I (%s) SELECT %s FROM json_populate_record(NULL::core.%I, $1::json)',
                       r.relname, cols, cols, r.relname) USING payload;
        RAISE EXCEPTION 'FAIL: % lets tenant % insert a row for %', r.relname, me, other;
      EXCEPTION WHEN insufficient_privilege THEN NULL;
      END;

      RESET ROLE;
      checks := checks + 1;
    END LOOP;
  END LOOP;
  RAISE NOTICE 'ok - cross-tenant isolation holds on % table checks (read, update, move, delete, insert)', checks;
END $$;

-- Without a tenant context, app sees nothing anywhere.
DO $$
DECLARE r record; n bigint;
BEGIN
  SET LOCAL ROLE app;
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
            WHERE ns.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
              AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
  LOOP
    EXECUTE format('SELECT count(*) FROM core.%I', r.relname) INTO n;
    IF n <> 0 THEN RAISE EXCEPTION 'FAIL: % returns % rows without a tenant context', r.relname, n; END IF;
  END LOOP;
  RESET ROLE;
  RAISE NOTICE 'ok - no tenant context: every tenant table returns zero rows (fail closed)';
END $$;

-- Partitions (after DB-9.04 conversion) are reachable only through their parent.
SELECT test_support.ok(
  NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
               WHERE ns.nspname = 'core' AND c.relispartition AND c.relkind = 'r'
                 AND (has_table_privilege('app', c.oid, 'SELECT') OR NOT c.relrowsecurity)),
  'no partition is directly readable by app');
