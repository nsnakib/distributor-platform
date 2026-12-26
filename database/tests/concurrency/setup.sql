-- Concurrency test helpers (installed in the test database after the fixture).
-- They implement the exact protocols of database design 5.1 (stock) and 5.2 (credit) so that
-- pgbench can hammer them from many parallel app sessions.
\set ON_ERROR_STOP on

-- Stock posting protocol: lock all affected balance rows in canonical (warehouse, product) order,
-- check availability, append RESERVE movements, apply deltas. One unit per product per call.
CREATE OR REPLACE FUNCTION test_support.concurrent_reserve(t uuid, wh uuid, prods uuid[], actor uuid) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE got int := 0; r record;
BEGIN
  PERFORM set_config('app.tenant_id', t::text, true);
  FOR r IN SELECT product_id, available FROM core.stock_balances
            WHERE tenant_id = t AND warehouse_id = wh AND product_id = ANY (prods)
            ORDER BY warehouse_id, product_id
              FOR UPDATE
  LOOP
    IF r.available >= 1 THEN
      INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta, reserved_delta,
                                        ref_type, ref_id, actor_type, actor_id)
      VALUES (uuidv7(), t, wh, r.product_id, 'RESERVE', 1, 0, 1, 'ORDER', uuidv7(), 'USER', actor);
      UPDATE core.stock_balances SET reserved = reserved + 1, version = version + 1, updated_at = now()
       WHERE tenant_id = t AND warehouse_id = wh AND product_id = r.product_id;
      got := got + 1;
    END IF;
  END LOOP;
  RETURN got;
END $$;

-- Submit with credit check: credit_check() locks the retailer's balance row, so concurrent
-- submits for one retailer are serialised and cannot all squeeze under the limit together.
CREATE OR REPLACE FUNCTION test_support.concurrent_submit(t uuid, total bigint) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE ok boolean; oid uuid := uuidv7();
BEGIN
  PERFORM set_config('app.tenant_id', t::text, true);
  SELECT within_limit INTO ok FROM core.credit_check(test_support.id(t, 'ret'), oid, total);
  INSERT INTO core.orders (id, tenant_id, order_no, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by, status,
                           hold_reasons, currency, prices_include_tax, subtotal_minor, total_minor, submitted_at, accepted_at)
  VALUES (oid, t, 'SO-C' || core.next_document_number('ORDER'), test_support.id(t, 'ret'), test_support.id(t, 'wh'),
          test_support.id(t, 'route'), test_support.id(t, 'pl'), 'STAFF', test_support.id(t, 'rep'),
          CASE WHEN ok THEN 'ACCEPTED' ELSE 'ON_HOLD' END, CASE WHEN ok THEN '{}'::text[] ELSE '{CREDIT_LIMIT}' END,
          'BDT', true, total, total, now(), CASE WHEN ok THEN now() END);
  RETURN CASE WHEN ok THEN 'ACCEPTED' ELSE 'ON_HOLD' END;
END $$;
GRANT EXECUTE ON FUNCTION test_support.concurrent_reserve(uuid, uuid, uuid[], uuid), test_support.concurrent_submit(uuid, bigint) TO app;

-- pgbench scripts read their parameters from here.
CREATE TABLE IF NOT EXISTS test_support.bench_params AS
SELECT test_support.tenant_a() AS t, test_support.id(test_support.tenant_a(), 'wh') AS wh,
       ARRAY[test_support.id(test_support.tenant_a(), 'p2'), test_support.id(test_support.tenant_a(), 'p1')] AS prods_desc,
       ARRAY[test_support.id(test_support.tenant_a(), 'p1'), test_support.id(test_support.tenant_a(), 'p2')] AS prods_asc,
       test_support.id(test_support.tenant_a(), 'owner') AS actor;
GRANT SELECT ON test_support.bench_params TO app;
SELECT pg_stat_reset();
