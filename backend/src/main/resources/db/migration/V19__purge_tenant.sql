-- V19 (Sprint 9; database design 9.3): tenant deletion after offboarding.
-- core.purge_tenant is owned and executable only by migrator, run from the ops pipeline with
-- two-person approval. It is the only path allowed to delete ledger rows: the append-only trigger
-- lets DELETE through only for current_user = migrator with app.purge_tenant = the row's tenant.

-- Delete order: every tenant table (partition parents, not partitions), children before parents,
-- computed from the live foreign keys so new tables are covered without editing this procedure.
CREATE OR REPLACE FUNCTION core.purge_order()
RETURNS TABLE (step int, rel regclass, self_ref boolean, has_id boolean)
LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  remaining oid[];
  ready     oid[];
  n         int := 0;
BEGIN
  SELECT array_agg(c.oid) INTO remaining
    FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
     AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped);

  WHILE cardinality(remaining) > 0 LOOP
    -- A table is ready when no other remaining table references it.
    SELECT array_agg(r) INTO ready FROM unnest(remaining) r
     WHERE NOT EXISTS (SELECT 1 FROM pg_constraint f
                        WHERE f.contype = 'f' AND f.confrelid = r AND f.conrelid <> r AND f.conrelid = ANY (remaining));
    IF ready IS NULL THEN
      RAISE EXCEPTION 'purge_order: foreign-key cycle among %', remaining::regclass[];
    END IF;
    FOREACH rel IN ARRAY ready::regclass[] LOOP
      n := n + 1; step := n;
      self_ref := EXISTS (SELECT 1 FROM pg_constraint f WHERE f.contype = 'f' AND f.conrelid = rel AND f.confrelid = rel);
      has_id   := EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = rel AND a.attname = 'id' AND NOT a.attisdropped);
      RETURN NEXT;
    END LOOP;
    remaining := ARRAY(SELECT r FROM unnest(remaining) r WHERE r <> ALL (ready));
  END LOOP;
END $$;

-- Call outside a transaction block (it commits after each batch so locks and WAL stay small):
--   CALL core.purge_tenant('<tenant uuid>', '<subdomain>', '<approver 1>', '<approver 2>');
CREATE OR REPLACE PROCEDURE core.purge_tenant(
  p_tenant_id         uuid,
  p_confirm_subdomain text,
  p_approver_1        text,
  p_approver_2        text,
  p_batch_size        int DEFAULT 5000)
LANGUAGE plpgsql
-- No SET clause: a procedure with one cannot COMMIT. Every name below is schema-qualified, and pg_catalog
-- is always searched first, so the caller's search_path cannot redirect anything.
AS $$
DECLARE
  t       record;
  r       record;
  deleted bigint;
  total   bigint := 0;
BEGIN
  IF current_user <> 'migrator' THEN
    RAISE EXCEPTION 'purge_tenant must run as migrator (current_user = %)', current_user USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF coalesce(btrim(p_approver_1), '') = '' OR coalesce(btrim(p_approver_2), '') = ''
     OR lower(btrim(p_approver_1)) = lower(btrim(p_approver_2)) THEN
    RAISE EXCEPTION 'purge_tenant needs two different approvers' USING ERRCODE = 'check_violation';
  END IF;
  IF p_batch_size NOT BETWEEN 100 AND 5000 THEN
    RAISE EXCEPTION 'batch size must be between 100 and 5000' USING ERRCODE = 'check_violation';
  END IF;

  SELECT id, subdomain, status, closed_at INTO t FROM core.tenants WHERE id = p_tenant_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant % not found', p_tenant_id USING ERRCODE = 'no_data_found';
  END IF;
  IF t.subdomain::text <> p_confirm_subdomain THEN
    RAISE EXCEPTION 'confirmation subdomain does not match tenant %', p_tenant_id USING ERRCODE = 'check_violation';
  END IF;
  IF t.status <> 'CLOSED' OR t.closed_at > now() - interval '30 days' THEN
    RAISE EXCEPTION 'tenant % is not CLOSED for 30 days (status %, closed_at %)', t.subdomain, t.status, t.closed_at
      USING ERRCODE = 'check_violation';
  END IF;

  RAISE NOTICE 'purge_tenant % (%) approved by % and %', t.subdomain, p_tenant_id, p_approver_1, p_approver_2;
  -- Transaction-local, set again after every COMMIT: the purge flag can never outlive a transaction.

  FOR r IN SELECT * FROM core.purge_order() ORDER BY step LOOP
    IF r.self_ref THEN
      -- Self-referencing rows (category tree, free lines) go in one statement so the FK is checked at its end.
      PERFORM set_config('app.purge_tenant', p_tenant_id::text, true);
      EXECUTE format('DELETE FROM %s WHERE tenant_id = $1', r.rel) USING p_tenant_id;
      GET DIAGNOSTICS deleted = ROW_COUNT;
      total := total + deleted;
      COMMIT;
    ELSE
      LOOP
        PERFORM set_config('app.purge_tenant', p_tenant_id::text, true);
        -- Batch key: id where the table has one (all ledgers and partitioned tables do), else the row's ctid.
        EXECUTE format('DELETE FROM %1$s WHERE tenant_id = $1 AND %2$I = ANY (ARRAY(SELECT %2$I FROM %1$s WHERE tenant_id = $1 LIMIT $2))',
                       r.rel, CASE WHEN r.has_id THEN 'id' ELSE 'ctid' END)
          USING p_tenant_id, p_batch_size;
        GET DIAGNOSTICS deleted = ROW_COUNT;
        total := total + deleted;
        COMMIT;
        EXIT WHEN deleted < p_batch_size;
      END LOOP;
    END IF;
  END LOOP;

  DELETE FROM core.tenants WHERE id = p_tenant_id;
  COMMIT;
  RAISE NOTICE 'purge_tenant %: % rows deleted, tenant row removed', t.subdomain, total;
END $$;

REVOKE ALL ON FUNCTION core.purge_order() FROM PUBLIC;
REVOKE ALL ON PROCEDURE core.purge_tenant(uuid, text, text, text, int) FROM PUBLIC;
