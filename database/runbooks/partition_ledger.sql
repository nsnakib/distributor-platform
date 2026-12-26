-- DB-9.04: convert one append-only ledger to monthly range partitions WITHOUT rewriting history
-- (design 8.3). Run as migrator. In production this file's body becomes a Flyway migration
-- (V<n>__partition_<table>.sql) when the ~50 M-row trigger is hit; see runbooks/partitioning.md.
--
-- psql variables:  table   = stock_movements | receivable_entries | audit_log | order_status_history
--                  cutover = first day of the first month stored in a NEW partition, e.g. 2027-06-01
-- Step 1 (separate run, no write block):   \set step validate
-- Step 2 (short transaction, lock_timeout): \set step swap
\set ON_ERROR_STOP on

\if :{?step} \else \set step all \endif
SELECT set_config('conv.table', :'table', false) AS t, set_config('conv.cutover', :'cutover', false) AS c,
       set_config('conv.step', :'step', false) AS s \gset

-- Step 1: prove every existing row is older than the cutover. NOT VALID + VALIDATE holds only a
-- SHARE UPDATE EXCLUSIVE lock, so writes continue; the validated CHECK lets ATTACH skip its scan.
DO $$
DECLARE t text := current_setting('conv.table'); c date := current_setting('conv.cutover')::date;
BEGIN
  IF current_setting('conv.step') NOT IN ('validate','all') THEN RETURN; END IF;
  IF t NOT IN ('stock_movements','receivable_entries','audit_log','order_status_history') THEN
    RAISE EXCEPTION 'not a ledger: %', t;
  END IF;
  IF c <= now()::date THEN RAISE EXCEPTION 'cutover % must be in the future (new rows still go to the legacy table until then)', c; END IF;
  EXECUTE format('ALTER TABLE core.%I ADD CONSTRAINT ck_%s_legacy_range CHECK (created_at < %L) NOT VALID', t, t, c::timestamptz);
  EXECUTE format('ALTER TABLE core.%I VALIDATE CONSTRAINT ck_%s_legacy_range', t, t);
  RAISE NOTICE 'validated: all rows of % are older than %', t, c;
END $$;

-- Step 2: swap in one short transaction. Keeps grants, RLS, append-only triggers, FKs and indexes.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE
  t   text := current_setting('conv.table');
  c   date := current_setting('conv.cutover')::date;
  leg text := t || '_legacy';
  k   record;
  m   date;
BEGIN
  IF current_setting('conv.step') NOT IN ('swap','all') THEN RETURN; END IF;
  IF (SELECT relkind FROM pg_class WHERE oid = ('core.' || t)::regclass) = 'p' THEN
    RAISE EXCEPTION '% is already partitioned', t;
  END IF;

  -- New partitioned parent with the same columns, defaults, CHECKs, PK and indexes.
  EXECUTE format('CREATE TABLE core.%I (LIKE core.%I INCLUDING ALL) PARTITION BY RANGE (created_at)', t || '_p', t);
  EXECUTE format('ALTER TABLE core.%I DROP CONSTRAINT IF EXISTS ck_%s_legacy_range', t || '_p', t);
  -- Same foreign keys (LIKE does not copy them).
  FOR k IN SELECT conname, pg_get_constraintdef(oid) AS def FROM pg_constraint
            WHERE conrelid = ('core.' || t)::regclass AND contype = 'f' LOOP
    EXECUTE format('ALTER TABLE core.%I ADD CONSTRAINT %I %s', t || '_p', k.conname || '_p', k.def);
  END LOOP;

  -- Swap names; drop the legacy table's own triggers (the parent's are cloned onto every partition).
  EXECUTE format('ALTER TABLE core.%I RENAME TO %I', t, leg);
  EXECUTE format('ALTER TABLE core.%I RENAME TO %I', t || '_p', t);
  EXECUTE format('DROP TRIGGER %I ON core.%I', 'trg_' || t || '_append_only', leg);
  EXECUTE format('DROP TRIGGER %I ON core.%I', 'trg_' || t || '_no_truncate', leg);
  EXECUTE format('ALTER TABLE core.%I ATTACH PARTITION core.%I FOR VALUES FROM (MINVALUE) TO (%L)', t, leg, c::timestamptz);
  -- Partitions are reached only through the parent: no direct privileges for app (legacy keeps its RLS).
  EXECUTE format('REVOKE ALL ON core.%I FROM app', leg);

  -- Monthly partitions from the cutover, three months ahead.
  m := c;
  WHILE m <= (date_trunc('month', greatest(now(), c::timestamptz)) + interval '3 months')::date LOOP
    EXECUTE format('CREATE TABLE core.%I PARTITION OF core.%I FOR VALUES FROM (%L) TO (%L)',
                   t || '_' || to_char(m, 'YYYYMM'), t, m::timestamptz, (m + interval '1 month')::timestamptz);
    EXECUTE format('REVOKE ALL ON core.%I FROM app', t || '_' || to_char(m, 'YYYYMM'));
    EXECUTE format('ALTER TABLE core.%I ENABLE ROW LEVEL SECURITY', t || '_' || to_char(m, 'YYYYMM'));
    m := (m + interval '1 month')::date;
  END LOOP;

  -- Security and behaviour on the new parent: RLS, append-only + revokes, maintenance grant.
  CALL core.apply_tenant_rls(('core.' || t)::regclass);
  CALL core.make_append_only(('core.' || t)::regclass);
  EXECUTE format('GRANT MAINTAIN ON core.%I TO maintenance', t);
  -- The old FK names stay on the legacy partition only; keep parent names canonical.
  FOR k IN SELECT conname FROM pg_constraint WHERE conrelid = ('core.' || t)::regclass AND contype = 'f' LOOP
    EXECUTE format('ALTER TABLE core.%I RENAME CONSTRAINT %I TO %I', t, k.conname, regexp_replace(k.conname, '_p$', ''));
  END LOOP;
  RAISE NOTICE 'core.% is now partitioned by month from %; history kept in core.%', t, c, leg;
END $$;
COMMIT;
