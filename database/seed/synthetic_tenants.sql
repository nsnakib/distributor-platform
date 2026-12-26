-- DB-2.06 / PQ-2.02: synthetic data for staging and load tests. Set-based, consistent ledgers
-- (balances are computed from the generated movements/entries, so reconciliation stays clean).
--
-- Run as migrator (table owner; RLS not forced) or a superuser, on a NON-PRODUCTION database:
--   database/scripts/seed.sh                    (local defaults below)
--   psql ... -v tenants=100 -v products=5000 -v retailers=500 -v days=90 -v orders_per_day=200 -v big_factor=5 -f ...
-- Tenant 1 ("synth-001") is the large design-partner-like tenant: big_factor x the orders of the others.
\set ON_ERROR_STOP on
\if :{?tenants}       \else \set tenants 100        \endif
\if :{?products}      \else \set products 300       \endif
\if :{?retailers}     \else \set retailers 120      \endif
\if :{?days}          \else \set days 60            \endif
\if :{?orders_per_day} \else \set orders_per_day 20 \endif
\if :{?big_factor}    \else \set big_factor 20      \endif

\o /dev/null
SELECT set_config('synth.tenants', :'tenants', false), set_config('synth.products', :'products', false),
       set_config('synth.retailers', :'retailers', false), set_config('synth.days', :'days', false),
       set_config('synth.orders_per_day', :'orders_per_day', false), set_config('synth.big_factor', :'big_factor', false);
\o

DO $guard$
BEGIN
  IF EXISTS (SELECT 1 FROM core.tenants WHERE subdomain::text NOT LIKE 'synth-%' AND status = 'ACTIVE' AND subdomain::text NOT LIKE 'tenant-%') THEN
    RAISE EXCEPTION 'refusing to seed: database holds real tenants';
  END IF;
END $guard$;

CREATE SCHEMA IF NOT EXISTS synth;

CREATE OR REPLACE PROCEDURE synth.seed_one(t uuid, idx int, n_products int, n_retailers int, n_days int, n_orders int)
LANGUAGE plpgsql AS $$
DECLARE
  owner uuid := uuidv7(); acct uuid := uuidv7(); pl uuid := uuidv7(); cnt bigint;
BEGIN
  PERFORM set_config('app.tenant_id', t::text, true);
  PERFORM setseed(idx / 100000.0);

  INSERT INTO core.tenants (id, name, subdomain, country_code, region, cell_id, time_zone, default_currency, status)
  VALUES (t, format('Synthetic Distributor %s', idx), format('synth-%s', lpad(idx::text, 3, '0')), 'BD', 'ap-south-1',
          'ap-south-1-c1', 'Asia/Dhaka', 'BDT', 'ACTIVE');
  INSERT INTO core.tenant_settings (tenant_id, go_live_date) VALUES (t, current_date - n_days - 1);
  INSERT INTO core.tax_rates (id, tenant_id, category_code, name, rate_bp) VALUES
    (uuidv7(), t, 'STANDARD', 'Standard VAT', 1500), (uuidv7(), t, 'EXEMPT', 'Exempt', 0);

  -- Staff
  CREATE TEMP TABLE s_users ON COMMIT DROP AS
  SELECT uuidv7() AS id, role, n FROM (
    SELECT 'SALES_REP' AS role, generate_series(1, 6) AS n UNION ALL
    SELECT 'WAREHOUSE_MANAGER', generate_series(1, 2) UNION ALL
    SELECT 'WAREHOUSE_STAFF', generate_series(1, 4) UNION ALL
    SELECT 'DELIVERY_STAFF', generate_series(1, 6)) x;
  INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, password_hash) VALUES
    (owner, t, 'STAFF', 'EMAIL_PASSWORD', 'Owner', format('owner@synth-%s.test', idx), '$argon2id$synthetic'),
    (acct, t, 'STAFF', 'EMAIL_PASSWORD', 'Accountant', format('acct@synth-%s.test', idx), '$argon2id$synthetic');
  INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
  SELECT id, t, 'STAFF', 'PHONE_OTP', role || ' ' || n, format('+8801%s%s', lpad(idx::text, 3, '0'), lpad((row_number() OVER ())::text, 6, '0'))
    FROM s_users;
  INSERT INTO core.user_roles (tenant_id, user_id, role)
  SELECT t, owner, 'OWNER' UNION ALL SELECT t, acct, 'ACCOUNTANT' UNION ALL SELECT t, id, role FROM s_users;

  -- Catalogue: 10 top categories x 4 subcategories; products; PCS base unit, CASE for every second product
  CREATE TEMP TABLE s_cat ON COMMIT DROP AS SELECT uuidv7() AS id, g AS n FROM generate_series(1, 10) g;
  CREATE TEMP TABLE s_sub ON COMMIT DROP AS SELECT uuidv7() AS id, c.id AS parent, c.n * 10 + g AS n FROM s_cat c, generate_series(1, 4) g;
  INSERT INTO core.categories (id, tenant_id, code, name, level) SELECT id, t, 'C' || n, 'Category ' || n, 1 FROM s_cat;
  INSERT INTO core.categories (id, tenant_id, code, name, level, parent_id, parent_level)
  SELECT id, t, 'S' || n, 'Subcategory ' || n, 2, parent, 1 FROM s_sub;
  CREATE TEMP TABLE s_prod ON COMMIT DROP AS
  SELECT uuidv7() AS id, g AS n, (SELECT array_agg(id ORDER BY n) FROM s_sub) AS subs,
         (1000 + floor(random() * 49000))::bigint AS price, CASE WHEN g % 2 = 0 THEN 12 * (1 + g % 2) ELSE NULL END AS case_factor
    FROM generate_series(1, n_products) g;
  INSERT INTO core.products (id, tenant_id, sku, name, barcode, category_id, base_unit, tax_category)
  SELECT id, t, 'SKU-' || lpad(n::text, 6, '0'), 'Product ' || n || ' ' || (ARRAY['soap','oil','rice','tea','biscuit','shampoo','salt','sugar'])[1 + n % 8],
         '89' || lpad(idx::text, 3, '0') || lpad(n::text, 8, '0'), subs[1 + n % 40], 'PCS', CASE WHEN n % 10 = 0 THEN 'EXEMPT' ELSE 'STANDARD' END
    FROM s_prod;
  CREATE TEMP TABLE s_unit ON COMMIT DROP AS
  SELECT uuidv7() AS id, p.id AS product_id, 'PCS' AS unit_name, 1::bigint AS factor, true AS is_base, p.price FROM s_prod p
  UNION ALL
  SELECT uuidv7(), p.id, 'CASE', p.case_factor, false, (p.price * p.case_factor * 97) / 100 FROM s_prod p WHERE p.case_factor IS NOT NULL;
  INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base)
  SELECT id, t, product_id, unit_name, factor, is_base FROM s_unit;
  INSERT INTO core.price_lists (id, tenant_id, code, name, currency, is_default) VALUES (pl, t, 'STD', 'Standard', 'BDT', true);
  INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor)
  SELECT uuidv7(), t, pl, product_id, id, price FROM s_unit;
  INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, product_id, percent_bp, valid_from)
  SELECT uuidv7(), t, 'Promo ' || n, 'PERCENT', id, 500, current_date - n_days FROM s_prod WHERE n % 25 = 0;

  -- Warehouses, routes (25 retailers each), retailers with logins
  CREATE TEMP TABLE s_wh ON COMMIT DROP AS SELECT uuidv7() AS id, g AS n FROM generate_series(1, 2) g;
  INSERT INTO core.warehouses (id, tenant_id, code, name, country_code, time_zone)
  SELECT id, t, 'WH-' || n, 'Warehouse ' || n, 'BD', 'Asia/Dhaka' FROM s_wh;
  INSERT INTO core.user_warehouses (tenant_id, user_id, warehouse_id)
  SELECT t, u.id, w.id FROM s_users u JOIN s_wh w ON w.n = 1 + u.n % 2 WHERE u.role IN ('WAREHOUSE_MANAGER','WAREHOUSE_STAFF');
  CREATE TEMP TABLE s_route ON COMMIT DROP AS
  SELECT uuidv7() AS id, g AS n, (SELECT id FROM s_wh WHERE n = 1 + g % 2) AS wh FROM generate_series(1, greatest(1, n_retailers / 25)) g;
  INSERT INTO core.routes (id, tenant_id, code, name, warehouse_id, visit_weekdays)
  SELECT id, t, 'R-' || n, 'Route ' || n, wh, ARRAY[1 + n % 6, 1 + (n + 3) % 6]::smallint[] FROM s_route;
  INSERT INTO core.route_assignments (id, tenant_id, route_id, user_id)
  SELECT uuidv7(), t, r.id, (SELECT id FROM s_users WHERE role = 'SALES_REP' AND n = 1 + r.n % 6) FROM s_route r;
  CREATE TEMP TABLE s_ret ON COMMIT DROP AS
  SELECT uuidv7() AS id, uuidv7() AS user_id, g AS n, r.id AS route_id, r.wh
    FROM generate_series(1, n_retailers) g
    JOIN s_route r ON r.n = 1 + (g - 1) % (SELECT count(*) FROM s_route);
  INSERT INTO core.retailers (id, tenant_id, code, name, country_code, route_id, credit_limit_minor, currency, phone_e164)
  SELECT id, t, 'RT-' || lpad(n::text, 5, '0'),
         (ARRAY['Rahim','Karim','Mitali','Shapla','Padma','Meghna','Jamuna','Sonali'])[1 + n % 8] || ' Store ' || n, 'BD', route_id,
         CASE WHEN n % 10 = 0 THEN NULL ELSE 5000000 END, 'BDT', format('+8809%s%s', lpad(idx::text, 3, '0'), lpad(n::text, 6, '0'))
    FROM s_ret;
  INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
  SELECT user_id, t, 'RETAILER', 'PHONE_OTP', 'Shop user ' || n, format('+8807%s%s', lpad(idx::text, 3, '0'), lpad(n::text, 6, '0')) FROM s_ret;
  INSERT INTO core.user_roles (tenant_id, user_id, role) SELECT t, user_id, 'RETAILER_USER' FROM s_ret;
  INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) SELECT t, id, user_id FROM s_ret;

  -- Opening stock: 1,000,000 base units of every product in every warehouse
  INSERT INTO core.stock_movements (id, created_at, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta, reserved_delta,
                                    actor_type, actor_label)
  SELECT uuidv7(), now() - make_interval(days => n_days + 1), t, w.id, p.id, 'OPENING_BALANCE', 1000000, 1000000, 0, 'SYSTEM', 'system:synthetic-seed'
    FROM s_wh w CROSS JOIN s_prod p;

  -- Orders: n_orders per day over n_days. Older than 2 days: delivered (95%) or cancelled; recent: open states.
  CREATE TEMP TABLE s_ord ON COMMIT DROP AS
  SELECT uuidv7() AS id, row_number() OVER (ORDER BY ts) AS rn, x.*
    FROM (SELECT r.id AS retailer_id, r.user_id AS ruser, r.route_id, r.wh,
                 (SELECT id FROM s_users WHERE role = 'SALES_REP' AND n = 1 + (g % 6)) AS rep,
                 now() - make_interval(days => d) + make_interval(secs => floor(random() * 36000)) AS ts,
                 d, g,
                 CASE WHEN d > 2 THEN CASE WHEN random() < 0.95 THEN 'DELIVERED' ELSE 'CANCELLED' END
                      ELSE (ARRAY['SUBMITTED','ON_HOLD','ACCEPTED','PICKING','PACKED','DISPATCHED','DELIVERED','DELIVERED'])[1 + floor(random() * 8)::int]
                 END AS status,
                 1 + floor(random() * 8)::int AS n_lines
            FROM (SELECT d, g, 1 + floor(random() * n_retailers)::int AS pick
                    FROM generate_series(0, n_days - 1) d CROSS JOIN generate_series(1, n_orders) g) dg
            JOIN s_ret r ON r.n = dg.pick) x;
  CREATE TEMP TABLE s_line ON COMMIT DROP AS
  SELECT uuidv7() AS id, o.id AS order_id, ol.l AS line_no, p.id AS product_id, u.id AS unit_id, p.n AS pn,
         (1 + floor(random() * 50))::bigint AS qty, u.price, CASE WHEN p.n % 10 = 0 THEN 0 ELSE 1500 END AS rate
    FROM (SELECT o.id AS oid, l, 1 + floor(random() * n_products)::int AS pick
            FROM s_ord o CROSS JOIN LATERAL generate_series(1, o.n_lines) l) ol
    JOIN s_ord o ON o.id = ol.oid
    JOIN s_prod p ON p.n = ol.pick
    JOIN s_unit u ON u.product_id = p.id AND u.is_base;

  INSERT INTO core.orders (id, tenant_id, order_no, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by, status, hold_reasons,
                           status_reason, currency, prices_include_tax, subtotal_minor, discount_minor, tax_minor, total_minor, content_hash,
                           submitted_at, accepted_at, dispatched_at, closed_at, created_at, updated_at)
  SELECT o.id, t, 'SO-' || lpad(o.rn::text, 6, '0'), o.retailer_id, o.wh, o.route_id, pl,
         CASE WHEN o.g % 3 = 0 THEN 'PORTAL' ELSE 'STAFF' END, CASE WHEN o.g % 3 = 0 THEN o.ruser ELSE o.rep END,
         o.status, CASE WHEN o.status = 'ON_HOLD' THEN '{CREDIT_LIMIT}'::text[] ELSE '{}' END,
         NULL, 'BDT', true, s.total, 0, s.tax, s.total, sha256(o.id::text::bytea),
         o.ts, CASE WHEN o.status NOT IN ('SUBMITTED','ON_HOLD','CANCELLED') THEN o.ts + interval '5 minutes' END,
         CASE WHEN o.status IN ('DISPATCHED','DELIVERED') THEN o.ts + interval '20 hours' END,
         CASE WHEN o.status IN ('DELIVERED','CANCELLED') THEN o.ts + interval '28 hours' END, o.ts, o.ts
    FROM s_ord o
    JOIN (SELECT order_id, sum(qty * price) AS total, sum(round(qty * price * rate / (10000.0 + rate)))::bigint AS tax
            FROM s_line GROUP BY order_id) s ON s.order_id = o.id;
  INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot, unit_factor, qty_ordered,
                                qty_picked_base, qty_delivered_base, unit_price_minor, tax_category, tax_rate_bp, tax_minor, line_total_minor,
                                created_at, updated_at)
  SELECT l.id, t, l.order_id, l.line_no, l.product_id, l.unit_id, 'SKU-' || lpad(l.pn::text, 6, '0'), 'Product ' || l.pn, 1, l.qty,
         CASE WHEN o.status IN ('PACKED','DISPATCHED','DELIVERED') THEN l.qty END,
         CASE WHEN o.status = 'DELIVERED' THEN l.qty END,
         l.price, CASE WHEN l.rate = 0 THEN 'EXEMPT' ELSE 'STANDARD' END, l.rate,
         round(l.qty * l.price * l.rate / (10000.0 + l.rate))::bigint, l.qty * l.price, o.ts, o.ts
    FROM s_line l JOIN s_ord o ON o.id = l.order_id;
  INSERT INTO core.order_status_history (id, created_at, tenant_id, order_id, from_status, to_status, actor_type, actor_id, actor_label, hold_reasons)
  SELECT uuidv7(), o.ts, t, o.id, 'DRAFT', 'SUBMITTED', 'USER', CASE WHEN o.g % 3 = 0 THEN o.ruser ELSE o.rep END, NULL, '{}' FROM s_ord o
  UNION ALL
  SELECT uuidv7(), o.ts + interval '5 minutes', t, o.id, 'SUBMITTED', o.status, 'SYSTEM', NULL, 'system:synthetic-seed',
         CASE WHEN o.status = 'ON_HOLD' THEN '{CREDIT_LIMIT}'::text[] ELSE '{}' END FROM s_ord o WHERE o.status <> 'SUBMITTED';
  INSERT INTO core.audit_log (id, created_at, tenant_id, actor_type, actor_label, action, entity_type, entity_id, after)
  SELECT uuidv7(), o.ts + interval '5 minutes', t, 'SYSTEM', 'system:synthetic-seed', 'order.status_changed', 'order', o.id,
         jsonb_build_object('status', o.status) FROM s_ord o;

  -- Stock: RESERVE for accepted-and-later orders, DISPATCH once dispatched
  INSERT INTO core.stock_movements (id, created_at, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta, reserved_delta,
                                    ref_type, ref_id, actor_type, actor_label)
  SELECT uuidv7(), o.ts + interval '5 minutes', t, o.wh, l.product_id, 'RESERVE', l.qty, 0, l.qty, 'ORDER', o.id, 'SYSTEM', 'system:synthetic-seed'
    FROM s_ord o JOIN s_line l ON l.order_id = o.id
   WHERE o.status IN ('ACCEPTED','PICKING','PACKED','DISPATCHED','DELIVERED')
  UNION ALL
  SELECT uuidv7(), o.ts + interval '20 hours', t, o.wh, l.product_id, 'DISPATCH', l.qty, -l.qty, -l.qty, 'ORDER', o.id, 'SYSTEM', 'system:synthetic-seed'
    FROM s_ord o JOIN s_line l ON l.order_id = o.id
   WHERE o.status IN ('DISPATCHED','DELIVERED');
  INSERT INTO core.stock_balances (tenant_id, warehouse_id, product_id, on_hand, reserved, last_movement_at)
  SELECT t, warehouse_id, product_id, sum(on_hand_delta), sum(reserved_delta), max(created_at)
    FROM core.stock_movements WHERE tenant_id = t GROUP BY warehouse_id, product_id;

  -- Trips (one per route and day with dispatched orders) and deliveries with invoices
  CREATE TEMP TABLE s_trip ON COMMIT DROP AS
  SELECT g.*, (SELECT id FROM s_users WHERE role = 'DELIVERY_STAFF' AND n = 1 + g.rn % 6) AS driver
    FROM (SELECT uuidv7() AS id, row_number() OVER (ORDER BY day, route_id) AS rn, route_id, wh, day,
                 bool_and(status = 'DELIVERED') AS done
            FROM (SELECT route_id, wh, (ts + interval '20 hours')::date AS day, status FROM s_ord
                   WHERE status IN ('DISPATCHED','DELIVERED')) x
           GROUP BY route_id, wh, day) g;
  INSERT INTO core.delivery_trips (id, tenant_id, trip_no, route_id, warehouse_id, driver_id, trip_date, status, dispatched_at, dispatched_by,
                                   returned_at, returned_by, closed_at, closed_by, created_at)
  SELECT id, t, 'TRIP-' || rn, route_id, wh, driver, day, CASE WHEN done THEN 'CLOSED' ELSE 'DISPATCHED' END,
         day + time '08:00', owner, CASE WHEN done THEN day + time '18:00' END, CASE WHEN done THEN driver END,
         CASE WHEN done THEN day + time '19:00' END, CASE WHEN done THEN owner END, day + time '07:00'
    FROM s_trip;
  CREATE TEMP TABLE s_dlv ON COMMIT DROP AS
  SELECT uuidv7() AS id, o.id AS order_id, o.retailer_id, o.status, o.ts, tr.id AS trip_id,
         row_number() OVER (PARTITION BY o.status = 'DELIVERED' ORDER BY o.ts) AS inv_n,
         (SELECT total_minor FROM core.orders WHERE id = o.id) AS total
    FROM s_ord o JOIN s_trip tr ON tr.route_id = o.route_id AND tr.day = (o.ts + interval '20 hours')::date
   WHERE o.status IN ('DISPATCHED','DELIVERED');
  INSERT INTO core.deliveries (id, tenant_id, trip_id, order_id, status, invoice_no, invoice_total_minor, currency, occurred_at, received_at, created_at)
  SELECT id, t, trip_id, order_id, CASE WHEN status = 'DELIVERED' THEN 'DELIVERED' ELSE 'PENDING' END,
         CASE WHEN status = 'DELIVERED' THEN 'INV-' || lpad(inv_n::text, 7, '0') END,
         CASE WHEN status = 'DELIVERED' THEN total END, 'BDT',
         CASE WHEN status = 'DELIVERED' THEN ts + interval '26 hours' END, CASE WHEN status = 'DELIVERED' THEN ts + interval '26 hours' END,
         ts + interval '20 hours'
    FROM s_dlv;

  -- Receivables: opening balance, invoice per delivered order, verified payment for 70% of them
  INSERT INTO core.receivable_entries (id, created_at, tenant_id, retailer_id, entry_type, amount_minor, currency, ref_type, ref_id,
                                       effective_date, actor_type, actor_label)
  SELECT uuidv7(), now() - make_interval(days => n_days + 1), t, id, 'OPENING_BALANCE', 1000 + floor(random() * 200000)::bigint, 'BDT',
         NULL, NULL, current_date - n_days - 1, 'SYSTEM', 'system:synthetic-seed'
    FROM s_ret;
  INSERT INTO core.receivable_entries (id, created_at, tenant_id, retailer_id, entry_type, amount_minor, currency, document_no, ref_type, ref_id,
                                       effective_date, actor_type, actor_label)
  SELECT uuidv7(), d.ts + interval '26 hours', t, d.retailer_id, 'INVOICE', d.total, 'BDT', 'INV-' || lpad(d.inv_n::text, 7, '0'), 'DELIVERY', d.id,
         (d.ts + interval '26 hours')::date, 'SYSTEM', 'system:synthetic-seed'
    FROM s_dlv d WHERE d.status = 'DELIVERED';
  CREATE TEMP TABLE s_pay ON COMMIT DROP AS
  SELECT uuidv7() AS id, uuidv7() AS entry_id, d.retailer_id, d.total, d.ts + interval '5 days' AS at, row_number() OVER (ORDER BY d.ts) AS rn
    FROM s_dlv d WHERE d.status = 'DELIVERED' AND d.ts + interval '5 days' < now() AND random() < 0.7;
  INSERT INTO core.receivable_entries (id, created_at, tenant_id, retailer_id, entry_type, amount_minor, currency, ref_type, ref_id,
                                       effective_date, actor_type, actor_id)
  SELECT entry_id, at, t, retailer_id, 'PAYMENT', -total, 'BDT', 'PAYMENT', id, at::date, 'USER', acct FROM s_pay;
  INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference, paid_on, source, status,
                             submitted_by, verified_by, verified_at, receivable_entry_id, receivable_entry_created_at, created_at)
  SELECT id, t, 'PAY-' || rn, retailer_id, (ARRAY['CASH','BANK_TRANSFER','MOBILE_WALLET'])[1 + rn % 3], total, 'BDT',
         CASE WHEN rn % 3 <> 0 THEN 'TXN-' || idx || '-' || rn END, at::date, 'ACCOUNTANT', 'VERIFIED', acct, acct, at, entry_id, at, at
    FROM s_pay;
  UPDATE core.retailer_balances b SET balance_minor = s.amount, last_entry_at = s.last_at
    FROM (SELECT retailer_id, sum(amount_minor) AS amount, max(created_at) AS last_at
            FROM core.receivable_entries WHERE tenant_id = t GROUP BY retailer_id) s
   WHERE b.tenant_id = t AND b.retailer_id = s.retailer_id;

  -- Counters continue after the generated numbers
  SELECT count(*) INTO cnt FROM s_ord;
  INSERT INTO core.order_counters (tenant_id, counter_type, period, next_value) VALUES
    (t, 'ORDER', '', cnt + 1),
    (t, 'TRIP', '', (SELECT count(*) + 1 FROM s_trip)),
    (t, 'PAYMENT', '', (SELECT count(*) + 1 FROM s_pay));
END $$;

DO $$
DECLARE
  n int := current_setting('synth.tenants')::int; i int; t0 timestamptz := clock_timestamp();
BEGIN
  FOR i IN 1..n LOOP
    CALL synth.seed_one(uuidv7(), i, current_setting('synth.products')::int, current_setting('synth.retailers')::int,
                        current_setting('synth.days')::int,
                        current_setting('synth.orders_per_day')::int * CASE WHEN i = 1 THEN current_setting('synth.big_factor')::int ELSE 1 END);
    COMMIT;
    IF i % 10 = 0 THEN RAISE NOTICE 'seeded % / % tenants (% s)', i, n, round(extract(epoch FROM clock_timestamp() - t0)); END IF;
  END LOOP;
END $$;

DROP SCHEMA synth CASCADE;
ANALYZE;
