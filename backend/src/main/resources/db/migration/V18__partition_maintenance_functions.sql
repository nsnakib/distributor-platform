-- V18 (Sprint 9; DB-9.04, design 8.3, 9.2): partition maintenance functions for the ledgers.
-- The ledgers start unpartitioned; database/runbooks/partitioning.md converts them at ~50 M rows.
-- These functions are what the maintenance role runs afterwards. They are no-ops on an
-- unpartitioned table, accept only the allow-listed parents, and never read row data.

CREATE TABLE core.partition_archive_manifests (
  table_name    text        NOT NULL,
  month_start   date        NOT NULL CONSTRAINT ck_pam_month CHECK (extract(day FROM month_start) = 1),
  object_prefix text        NOT NULL,           -- s3://<cell-bucket>/archive/<table>/<yyyy-mm>/
  row_count     bigint      NOT NULL CONSTRAINT ck_pam_rows CHECK (row_count >= 0),
  checksum      text        NOT NULL,
  recorded_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_partition_archive_manifests PRIMARY KEY (table_name, month_start)
);
REVOKE ALL ON core.partition_archive_manifests FROM app;
GRANT SELECT ON core.partition_archive_manifests TO maintenance;

-- Platform bookkeeping table without tenant data (D61 allow-list extended in the guard below).
CREATE OR REPLACE FUNCTION core.allowed_partition_parent(p_table regclass) RETURNS boolean
  LANGUAGE sql IMMUTABLE
  SET search_path = pg_catalog
AS $$
  SELECT p_table::text IN ('core.stock_movements','core.receivable_entries','core.audit_log',
                           'core.order_status_history','core.outbox_events')
$$;

-- Create the current month and p_months_ahead future monthly partitions (idempotent).
CREATE OR REPLACE FUNCTION core.ensure_monthly_partitions(p_table regclass, p_months_ahead int DEFAULT 3)
  RETURNS int
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, core
AS $$
DECLARE
  rel  text := (SELECT relname FROM pg_class WHERE oid = p_table);
  m    date;
  made int := 0;
  part text;
BEGIN
  IF NOT core.allowed_partition_parent(p_table) THEN
    RAISE EXCEPTION '% is not an allow-listed partitioned ledger', p_table USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (SELECT relkind FROM pg_class WHERE oid = p_table) <> 'p' THEN
    RETURN 0;                                   -- not partitioned yet: nothing to do
  END IF;
  IF p_months_ahead NOT BETWEEN 0 AND 12 THEN
    RAISE EXCEPTION 'p_months_ahead must be 0-12';
  END IF;
  FOR i IN 0..p_months_ahead LOOP
    m := (date_trunc('month', now() AT TIME ZONE 'UTC') + make_interval(months => i))::date;
    part := format('%s_%s', rel, to_char(m, 'YYYYMM'));
    IF to_regclass('core.' || part) IS NULL THEN
      BEGIN
        EXECUTE format('CREATE TABLE core.%I PARTITION OF %s FOR VALUES FROM (%L) TO (%L)',
                       part, p_table, m::timestamptz, (m + interval '1 month')::timestamptz);
        -- A partition is reachable only through its parent (whose RLS policy filters tenants):
        -- no direct privileges, and RLS enabled with no policy (deny) as a second layer.
        EXECUTE format('REVOKE ALL ON core.%I FROM app', part);
        EXECUTE format('ALTER TABLE core.%I ENABLE ROW LEVEL SECURITY', part);
        made := made + 1;
      EXCEPTION WHEN invalid_object_definition THEN
        NULL;                                   -- month already covered (e.g. by the legacy partition)
      END;
    END IF;
  END LOOP;
  RETURN made;
END $$;

-- Detach and drop one archived month. Refuses unless its archive manifest is recorded (design 9.2).
CREATE OR REPLACE FUNCTION core.detach_archived_partition(p_table regclass, p_month date)
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, core
AS $$
DECLARE
  rel  text := (SELECT relname FROM pg_class WHERE oid = p_table);
  part text := format('%s_%s', rel, to_char(p_month, 'YYYYMM'));
BEGIN
  IF NOT core.allowed_partition_parent(p_table) THEN
    RAISE EXCEPTION '% is not an allow-listed partitioned ledger', p_table USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_month > (date_trunc('month', now()) - interval '24 months')::date THEN
    RAISE EXCEPTION 'partitions younger than 24 months stay online (design 9.1)';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM core.partition_archive_manifests WHERE table_name = rel AND month_start = p_month) THEN
    RAISE EXCEPTION 'no archive manifest for % %: archive first', rel, p_month;
  END IF;
  IF to_regclass('core.' || part) IS NULL THEN
    RAISE EXCEPTION 'partition core.% does not exist', part;
  END IF;
  -- Plain DETACH: DETACH ... CONCURRENTLY cannot run inside a function; the lock is brief on an old month.
  EXECUTE format('ALTER TABLE %s DETACH PARTITION core.%I', p_table, part);
  EXECUTE format('DROP TABLE core.%I', part);
END $$;

REVOKE EXECUTE ON FUNCTION core.ensure_monthly_partitions(regclass, int), core.detach_archived_partition(regclass, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.ensure_monthly_partitions(regclass, int), core.detach_archived_partition(regclass, date) TO maintenance;
