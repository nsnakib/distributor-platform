-- DB-3.05, DB-7.02, DB-9.01: EXPLAIN ANALYZE of every hot query (database design 8.2) on the largest
-- tenant of the synthetic dataset, executed as app under RLS exactly as the API runs them.
-- Each query runs 3 times (warm cache); the best time is compared with its design target.
-- Output: perf.results (also printed). Run: database/scripts/perf.sh
\set ON_ERROR_STOP on
DROP SCHEMA IF EXISTS perf CASCADE;
CREATE SCHEMA perf;
CREATE TABLE perf.results (n int, name text, target_ms numeric, best_ms numeric, rows bigint, seq_scans text, plan json);

-- Parameters from the largest tenant.
CREATE TABLE perf.p AS
SELECT t.id AS tenant,
       (SELECT retailer_id FROM core.orders WHERE tenant_id = t.id GROUP BY retailer_id ORDER BY count(*) DESC LIMIT 1) AS retailer,
       (SELECT id FROM core.warehouses WHERE tenant_id = t.id ORDER BY code LIMIT 1) AS warehouse,
       (SELECT product_id FROM core.stock_movements WHERE tenant_id = t.id GROUP BY product_id ORDER BY count(*) DESC LIMIT 1) AS product,
       (SELECT r.user_id FROM core.route_assignments r WHERE r.tenant_id = t.id LIMIT 1) AS rep,
       (SELECT driver_id FROM core.delivery_trips WHERE tenant_id = t.id GROUP BY driver_id ORDER BY count(*) DESC LIMIT 1) AS driver,
       (SELECT max(trip_date) FROM core.delivery_trips WHERE tenant_id = t.id) AS trip_date,
       (SELECT id FROM core.orders WHERE tenant_id = t.id ORDER BY created_at DESC LIMIT 1) AS some_order,
       (SELECT array_agg(id) FROM (SELECT id FROM core.products WHERE tenant_id = t.id ORDER BY sku LIMIT 50) x) AS products50
  FROM core.tenants t WHERE t.subdomain = 'synth-001';
GRANT USAGE ON SCHEMA perf TO app;
GRANT SELECT ON perf.p TO app;

CREATE TABLE perf.q (n int, name text, target_ms numeric, sql text);
INSERT INTO perf.q VALUES
 (1, 'Order list by status (page 50)', 50,
  $$SELECT id, order_no, retailer_id, status, total_minor, created_at FROM core.orders
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND status = 'DELIVERED' ORDER BY created_at DESC, id DESC LIMIT 50$$),
 (2, 'Order list, keyset page 2', 50,
  $$SELECT id, order_no, status, created_at FROM core.orders
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND status = 'DELIVERED'
       AND (created_at, id) < (SELECT created_at, id FROM core.orders WHERE tenant_id = (SELECT tenant FROM perf.p) AND status = 'DELIVERED'
                                ORDER BY created_at DESC, id DESC OFFSET 49 LIMIT 1)
     ORDER BY created_at DESC, id DESC LIMIT 50$$),
 (3, 'Retailer order history (portal)', 30,
  $$SELECT id, order_no, status, total_minor, created_at FROM core.orders
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND retailer_id = (SELECT retailer FROM perf.p) ORDER BY created_at DESC LIMIT 20$$),
 (4, 'Warehouse queue', 20,
  $$SELECT id, order_no, status, created_at FROM core.orders
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND warehouse_id = (SELECT warehouse FROM perf.p)
       AND status IN ('ACCEPTED','PICKING','PACKED') ORDER BY created_at LIMIT 100$$),
 (5, 'My retailers (sales rep)', 30,
  $$SELECT r.id, r.code, r.name FROM core.route_assignments a
      JOIN core.retailers r ON r.tenant_id = a.tenant_id AND r.route_id = a.route_id
     WHERE a.tenant_id = (SELECT tenant FROM perf.p) AND a.user_id = (SELECT rep FROM perf.p) AND a.valid_to IS NULL
     ORDER BY r.name LIMIT 200$$),
 (6, 'Product search (trigram)', 80,
  $$SELECT id, sku, name FROM core.products
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND name ILIKE '%rice%' AND status = 'ACTIVE' ORDER BY name LIMIT 20$$),
 (7, 'Product by barcode', 10,
  $$SELECT id, sku, name FROM core.products WHERE tenant_id = (SELECT tenant FROM perf.p) AND barcode = '89001' || '00000042'$$),
 (8, 'Price resolution, 50 lines', 20,
  $$SELECT i.product_id, i.unit_id, i.price_minor FROM core.price_list_items i
     WHERE i.tenant_id = (SELECT tenant FROM perf.p)
       AND i.price_list_id = (SELECT id FROM core.price_lists WHERE tenant_id = (SELECT tenant FROM perf.p) AND is_default AND status = 'ACTIVE')
       AND i.product_id IN (SELECT unnest(products50) FROM perf.p)$$),
 (9, 'Discount rules for 50 products', 20,
  $$SELECT * FROM core.discount_rules d WHERE d.tenant_id = (SELECT tenant FROM perf.p) AND d.status = 'ACTIVE'
       AND d.product_id IN (SELECT unnest(products50) FROM perf.p) AND d.valid_from <= current_date
       AND (d.valid_to IS NULL OR d.valid_to >= current_date)$$),
 (10, 'Availability on order entry', 5,
  $$SELECT product_id, available FROM core.stock_balances
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND warehouse_id = (SELECT warehouse FROM perf.p)
       AND product_id IN (SELECT unnest(products50) FROM perf.p)$$),
 (11, 'Credit check (function, locks balance row)', 10,
  $$SELECT * FROM core.credit_check((SELECT retailer FROM perf.p), uuidv7(), 100000)$$),
 (12, 'Duplicate check (D23)', 10,
  $$SELECT core.find_possible_duplicate((SELECT retailer FROM perf.p), sha256('x'::bytea), uuidv7())$$),
 (13, 'Stock card, latest 50 movements', 100,
  $$SELECT id, movement_type, qty_base, on_hand_delta, created_at FROM core.stock_movements
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND product_id = (SELECT product FROM perf.p)
       AND warehouse_id = (SELECT warehouse FROM perf.p) ORDER BY created_at DESC LIMIT 50$$),
 (14, 'Dispatch board (trips of a day + stops)', 50,
  $$SELECT t.id, t.trip_no, t.status, count(d.id) FROM core.delivery_trips t
      LEFT JOIN core.deliveries d ON d.tenant_id = t.tenant_id AND d.trip_id = t.id
     WHERE t.tenant_id = (SELECT tenant FROM perf.p) AND t.trip_date = (SELECT trip_date FROM perf.p) GROUP BY t.id$$),
 (15, 'Driver''s trips (PWA)', 30,
  $$SELECT id, trip_no, trip_date, status FROM core.delivery_trips
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND driver_id = (SELECT driver FROM perf.p) ORDER BY trip_date DESC LIMIT 10$$),
 (16, 'Retailer statement, 90 days (function)', 50,
  $$SELECT * FROM core.retailer_statement((SELECT retailer FROM perf.p), current_date - 90, current_date)$$),
 (17, 'Payment verification queue', 20,
  $$SELECT id, payment_no, amount_minor FROM core.payments
     WHERE tenant_id = (SELECT tenant FROM perf.p) AND status = 'PENDING_VERIFICATION' ORDER BY created_at LIMIT 50$$),
 (18, 'Audit by entity', 100,
  $$SELECT * FROM core.audit_log WHERE tenant_id = (SELECT tenant FROM perf.p) AND entity_type = 'order'
       AND entity_id = (SELECT some_order FROM perf.p) ORDER BY created_at$$),
 (19, 'Audit viewer default page', 100,
  $$SELECT * FROM core.audit_log WHERE tenant_id = (SELECT tenant FROM perf.p) ORDER BY created_at DESC LIMIT 50$$),
 (20, 'Dashboard: orders by status today', 200,
  $$SELECT * FROM core.dashboard_orders_by_status(date_trunc('day', now()), now())$$),
 (21, 'Dashboard: receivables summary', 200,
  $$SELECT * FROM core.dashboard_receivables_summary()$$),
 (22, 'Dashboard: low stock', 200,
  $$SELECT * FROM core.dashboard_low_stock((SELECT warehouse FROM perf.p), 999000)$$),
 (23, 'Dashboard: pending work', 200,
  $$SELECT * FROM core.dashboard_pending_work()$$),
 (24, 'Nightly stock reconciliation (whole tenant)', 5000,
  $$SELECT * FROM core.stock_reconciliation()$$),
 (25, 'Nightly receivable reconciliation (whole tenant)', 5000,
  $$SELECT * FROM core.receivable_reconciliation()$$),
 (26, 'Nightly reservation reconciliation (whole tenant)', 5000,
  $$SELECT * FROM core.reservation_reconciliation()$$);
GRANT SELECT ON perf.q TO app;

DO $$
DECLARE q record; plan json; best numeric; ms numeric; seq text; i int; t uuid := (SELECT tenant FROM perf.p);
BEGIN
  FOR q IN SELECT * FROM perf.q ORDER BY n LOOP
    best := NULL;
    FOR i IN 1..3 LOOP
      SET LOCAL ROLE app;
      PERFORM set_config('app.tenant_id', t::text, true);
      EXECUTE 'EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' || q.sql INTO plan;
      RESET ROLE;
      ms := (plan -> 0 ->> 'Execution Time')::numeric;
      best := least(coalesce(best, ms), ms);
    END LOOP;
    SELECT string_agg(DISTINCT m[1], ', ') INTO seq
      FROM regexp_matches(plan::text, '"Node Type": "Seq Scan",[^}]*?"Relation Name": "([a-z_]+)"', 'g') AS m
     WHERE m[1] IN ('orders','order_lines','stock_movements','receivable_entries','audit_log','order_status_history',
                    'products','price_list_items','retailers','deliveries','payments');
    INSERT INTO perf.results VALUES (q.n, q.name, q.target_ms, round(best, 2),
                                     (plan -> 0 -> 'Plan' ->> 'Actual Rows')::numeric::bigint, seq, plan);
  END LOOP;
END $$;

SELECT n AS "#", name AS query, target_ms AS "target ms", best_ms AS "measured ms",
       CASE WHEN best_ms <= target_ms THEN 'PASS' ELSE 'OVER' END AS result,
       coalesce(seq_scans, '-') AS "seq scan on large table"
  FROM perf.results ORDER BY n;
