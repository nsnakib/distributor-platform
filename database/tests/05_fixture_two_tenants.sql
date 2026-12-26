-- Fixture: one complete, consistent business history per tenant (A and B), touching EVERY tenant table.
-- Ledgers are posted exactly as the backend will (movement + balance in one step), so the
-- reconciliation functions must report zero mismatches. Key ids are kept in test_support.ids.
\set ON_ERROR_STOP on

CREATE TABLE IF NOT EXISTS test_support.ids (tenant_id uuid, name text, id uuid, PRIMARY KEY (tenant_id, name));
GRANT SELECT ON test_support.ids TO PUBLIC;
CREATE OR REPLACE FUNCTION test_support.id(p_tenant uuid, p_name text) RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT id FROM test_support.ids WHERE tenant_id = p_tenant AND name = p_name $$;
GRANT EXECUTE ON FUNCTION test_support.id(uuid, text) TO PUBLIC;

-- Posting helpers that mirror the StockLedger / receivables posting protocol (design 5.1, 5.2).
CREATE OR REPLACE PROCEDURE test_support.post_stock(t uuid, wh uuid, prod uuid, mtype text, qty bigint,
                                                    ref_type text, ref_id uuid, actor uuid, reason text DEFAULT NULL,
                                                    approver uuid DEFAULT NULL)
LANGUAGE plpgsql AS $$
DECLARE d_on bigint; d_res bigint;
BEGIN
  SELECT CASE mtype WHEN 'RESERVE' THEN 0 WHEN 'RELEASE' THEN 0 WHEN 'DISPATCH' THEN -qty WHEN 'ADJUSTMENT_OUT' THEN -qty ELSE qty END,
         CASE mtype WHEN 'RESERVE' THEN qty WHEN 'RELEASE' THEN -qty WHEN 'DISPATCH' THEN -qty ELSE 0 END
    INTO d_on, d_res;
  INSERT INTO core.stock_balances (tenant_id, warehouse_id, product_id) VALUES (t, wh, prod) ON CONFLICT DO NOTHING;
  PERFORM 1 FROM core.stock_balances WHERE tenant_id = t AND warehouse_id = wh AND product_id = prod FOR UPDATE;
  INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta,
                                    reserved_delta, ref_type, ref_id, reason, actor_type, actor_id, approved_by)
  VALUES (uuidv7(), t, wh, prod, mtype, qty, d_on, d_res, ref_type, ref_id, reason, 'USER', actor, approver);
  UPDATE core.stock_balances SET on_hand = on_hand + d_on, reserved = reserved + d_res,
         last_movement_at = now(), updated_at = now(), version = version + 1
   WHERE tenant_id = t AND warehouse_id = wh AND product_id = prod;
END $$;

CREATE OR REPLACE FUNCTION test_support.post_receivable(t uuid, ret uuid, etype text, amount bigint, doc text,
                                                         ref_type text, ref_id uuid, actor uuid, eff date,
                                                         reason text DEFAULT NULL, approver uuid DEFAULT NULL,
                                                         OUT entry_id uuid, OUT entry_at timestamptz)
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM 1 FROM core.retailer_balances WHERE tenant_id = t AND retailer_id = ret FOR UPDATE;
  entry_id := uuidv7(); entry_at := clock_timestamp();
  INSERT INTO core.receivable_entries (id, created_at, tenant_id, retailer_id, entry_type, amount_minor, currency, document_no,
                                       ref_type, ref_id, effective_date, reason, actor_type, actor_id, approved_by)
  VALUES (entry_id, entry_at, t, ret, etype, amount, 'BDT', doc, ref_type, ref_id, eff, reason, 'USER', actor, approver);
  UPDATE core.retailer_balances SET balance_minor = balance_minor + amount, last_entry_at = now(), updated_at = now(),
         version = version + 1 WHERE tenant_id = t AND retailer_id = ret;
END $$;

CREATE OR REPLACE PROCEDURE test_support.seed_tenant(t uuid, tag text)
LANGUAGE plpgsql AS $$
DECLARE
  owner uuid := uuidv7(); rep uuid := uuidv7(); wm uuid := uuidv7(); driver uuid := uuidv7();
  acct uuid := uuidv7(); ruser uuid := uuidv7();
  cat1 uuid := uuidv7(); cat2 uuid := uuidv7(); p1 uuid := uuidv7(); p2 uuid := uuidv7();
  u1_pcs uuid := uuidv7(); u1_case uuid := uuidv7(); u2_pcs uuid := uuidv7();
  wh uuid := uuidv7(); pl uuid := uuidv7(); dr1 uuid := uuidv7(); dr2 uuid := uuidv7();
  route uuid := uuidv7(); ret uuid := uuidv7(); imp uuid := uuidv7();
  o1 uuid := uuidv7(); l1 uuid := uuidv7(); l3 uuid := uuidv7(); l4 uuid := uuidv7();
  o2 uuid := uuidv7(); o2l1 uuid := uuidv7();
  pt uuid := uuidv7(); trip uuid := uuidv7(); dlv uuid := uuidv7();
  rtn uuid := uuidv7(); pay uuid := uuidv7(); rar uuid := uuidv7();
  sc uuid := uuidv7(); scl uuid := uuidv7(); sar uuid := uuidv7(); disc uuid := uuidv7();
  cart uuid := uuidv7(); mv_id uuid; mv_at timestamptz; e_id uuid; e_at timestamptz;
  today date := current_date;
  phone_prefix text := CASE tag WHEN 'a' THEN '+88017100' ELSE '+88017200' END;
BEGIN
  PERFORM set_config('app.tenant_id', t::text, true);

  INSERT INTO core.tenant_settings (tenant_id, go_live_date) VALUES (t, today + 30);

  -- Identity
  INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, phone_e164, password_hash, status) VALUES
    (owner,  t, 'STAFF',    'EMAIL_PASSWORD', 'Owner '||tag,      'owner@'||tag||'.test', NULL, '$argon2id$v=19$fake', 'ACTIVE'),
    (rep,    t, 'STAFF',    'PHONE_OTP',      'Rep '||tag,        NULL, phone_prefix||'0001', NULL, 'ACTIVE'),
    (wm,     t, 'STAFF',    'EMAIL_PASSWORD', 'Manager '||tag,    'wm@'||tag||'.test', NULL, '$argon2id$v=19$fake', 'ACTIVE'),
    (driver, t, 'STAFF',    'PHONE_OTP',      'Driver '||tag,     NULL, phone_prefix||'0002', NULL, 'ACTIVE'),
    (acct,   t, 'STAFF',    'EMAIL_PASSWORD', 'Accountant '||tag, 'acct@'||tag||'.test', NULL, '$argon2id$v=19$fake', 'ACTIVE'),
    (ruser,  t, 'RETAILER', 'PHONE_OTP',      'Shop user '||tag,  NULL, phone_prefix||'0003', NULL, 'ACTIVE');
  INSERT INTO core.user_roles (tenant_id, user_id, role) VALUES
    (t, owner, 'OWNER'), (t, rep, 'SALES_REP'), (t, wm, 'WAREHOUSE_MANAGER'), (t, driver, 'DELIVERY_STAFF'),
    (t, acct, 'ACCOUNTANT'), (t, ruser, 'RETAILER_USER');
  INSERT INTO core.refresh_tokens (id, tenant_id, user_id, family_id, token_hash, cell_id, expires_at)
    VALUES (uuidv7(), t, owner, uuidv7(), sha256(('rt-'||tag)::bytea), 'ap-south-1-c1', now() + interval '30 days');
  INSERT INTO core.password_reset_tokens (id, tenant_id, user_id, token_hash, expires_at)
    VALUES (uuidv7(), t, owner, sha256(('pr-'||tag)::bytea), now() + interval '30 minutes');
  INSERT INTO core.otp_challenges (id, tenant_id, phone_e164, user_id, code_hash, expires_at, last_sent_at)
    VALUES (uuidv7(), t, phone_prefix||'0003', ruser, sha256(('otp-'||tag)::bytea), now() + interval '5 minutes', now());
  INSERT INTO core.audit_log (id, tenant_id, actor_type, actor_id, action, entity_type, entity_id, after)
    VALUES (uuidv7(), t, 'USER', owner, 'user.role_granted', 'user', rep, '{"role":"SALES_REP"}');
  INSERT INTO core.outbox_events (id, tenant_id, aggregate_type, aggregate_id, event_type, payload)
    VALUES (uuidv7(), t, 'user', rep, 'user.invited.v1', jsonb_build_object('userId', rep));

  -- Catalogue (Sprint 2)
  INSERT INTO core.tax_rates (id, tenant_id, category_code, name, rate_bp) VALUES
    (uuidv7(), t, 'STANDARD', 'Standard VAT', 1500), (uuidv7(), t, 'EXEMPT', 'Exempt', 0);
  INSERT INTO core.categories (id, tenant_id, code, name, level) VALUES (cat1, t, 'HOME', 'Home care', 1);
  INSERT INTO core.categories (id, tenant_id, code, name, level, parent_id, parent_level) VALUES (cat2, t, 'SOAP', 'Soap', 2, cat1, 1);
  INSERT INTO core.products (id, tenant_id, sku, name, barcode, category_id, base_unit, tax_category) VALUES
    (p1, t, 'SOAP-100', 'Soap 100 g', '8901000000'||tag||'1', cat2, 'PCS', 'STANDARD'),
    (p2, t, 'SOAP-200', 'Soap 200 g', NULL, cat2, 'PCS', 'STANDARD');
  INSERT INTO core.product_units (id, tenant_id, product_id, unit_name, factor_to_base, is_base) VALUES
    (u1_pcs, t, p1, 'PCS', 1, true), (u1_case, t, p1, 'CASE', 24, false), (u2_pcs, t, p2, 'PCS', 1, true);
  INSERT INTO core.warehouses (id, tenant_id, code, name, country_code, time_zone) VALUES (wh, t, 'DHK-1', 'Dhaka 1', 'BD', 'Asia/Dhaka');
  INSERT INTO core.user_warehouses (tenant_id, user_id, warehouse_id) VALUES (t, wm, wh);
  INSERT INTO core.price_lists (id, tenant_id, code, name, currency, is_default) VALUES (pl, t, 'STD', 'Standard', 'BDT', true);
  INSERT INTO core.price_list_items (id, tenant_id, price_list_id, product_id, unit_id, price_minor) VALUES
    (uuidv7(), t, pl, p1, u1_pcs, 10000), (uuidv7(), t, pl, p1, u1_case, 240000), (uuidv7(), t, pl, p2, u2_pcs, 5000);
  INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, product_id, percent_bp, valid_from) VALUES
    (dr1, t, '10% soap cases', 'PERCENT', p1, 1000, today - 10);
  INSERT INTO core.discount_rules (id, tenant_id, name, rule_type, product_id, buy_qty_base, free_qty_base, valid_from) VALUES
    (dr2, t, 'Buy 10 get 1', 'BUY_X_GET_Y', p2, 10, 1, today - 10);
  INSERT INTO core.routes (id, tenant_id, code, name, warehouse_id, visit_weekdays) VALUES (route, t, 'R-01', 'Route 1', wh, '{1,4}');
  INSERT INTO core.route_assignments (id, tenant_id, route_id, user_id) VALUES (uuidv7(), t, route, rep);
  INSERT INTO core.retailers (id, tenant_id, code, name, country_code, route_id, credit_limit_minor, currency)
    VALUES (ret, t, 'RT-001', 'Rahim Store '||tag, 'BD', route, 2000000, 'BDT');   -- balance row created by trigger
  INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) VALUES (t, ret, ruser);
  INSERT INTO core.invitations (id, tenant_id, login_method, phone_e164, retailer_id, roles, token_hash, invited_by, expires_at)
    VALUES (uuidv7(), t, 'PHONE_OTP', phone_prefix||'0009', ret, '{RETAILER_USER}', sha256(('inv-'||tag)::bytea), owner, now() + interval '7 days');
  INSERT INTO core.feature_flags (id, tenant_id, flag_key, enabled) VALUES (uuidv7(), t, 'portal.returns', true);
  INSERT INTO core.import_jobs (id, tenant_id, import_type, warehouse_id, file_key, file_sha256, status, total_rows, valid_rows,
                                requested_by, started_at, finished_at)
    VALUES (imp, t, 'OPENING_STOCK', wh, 'imports/'||tag||'/stock.csv', sha256(('stock-'||tag)::bytea), 'COMPLETED', 2, 2, owner, now(), now());

  -- Opening stock and opening balance (D6)
  CALL test_support.post_stock(t, wh, p1, 'OPENING_BALANCE', 1000, 'IMPORT_JOB', imp, owner);
  CALL test_support.post_stock(t, wh, p2, 'OPENING_BALANCE', 500, 'IMPORT_JOB', imp, owner);
  PERFORM test_support.post_receivable(t, ret, 'OPENING_BALANCE', 50000, NULL, 'IMPORT_JOB', imp, owner, today - 5);

  -- Order O1: accepted, picked, dispatched, partly delivered (Sprints 3-6)
  INSERT INTO core.orders (id, tenant_id, order_no, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by, status,
                           currency, prices_include_tax, subtotal_minor, discount_minor, tax_minor, total_minor, content_hash,
                           submitted_at, accepted_at, dispatched_at, closed_at)
  VALUES (o1, t, 'SO-' || lpad(core.next_document_number('ORDER')::text, 6, '0'), ret, wh, route, pl, 'STAFF', rep, 'PARTIALLY_DELIVERED',
          'BDT', true, 580000, 48000, 69391, 532000, sha256('o1'::bytea), now() - interval '2 days', now() - interval '2 days',
          now() - interval '1 day', now() - interval '20 hours');
  INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot, unit_factor,
                                qty_ordered, qty_picked_base, qty_delivered_base, unit_price_minor, discount_rule_id, rule_discount_minor,
                                tax_category, tax_rate_bp, tax_minor, line_total_minor) VALUES
    (l1, t, o1, 1, p1, u1_case, 'SOAP-100', 'Soap 100 g', 24, 2, 48, 40, 240000, dr1, 48000, 'STANDARD', 1500, 56348, 432000),
    (l3, t, o1, 2, p2, u2_pcs, 'SOAP-200', 'Soap 200 g', 1, 20, 20, 20, 5000, NULL, 0, 'STANDARD', 1500, 13043, 100000);
  INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot, unit_factor,
                                qty_ordered, qty_picked_base, qty_delivered_base, is_free, parent_line_id, unit_price_minor, discount_rule_id,
                                tax_category, tax_rate_bp, tax_minor, line_total_minor) VALUES
    (l4, t, o1, 3, p2, u2_pcs, 'SOAP-200', 'Soap 200 g', 1, 2, 2, 2, true, l3, 0, dr2, 'STANDARD', 1500, 0, 0);
  INSERT INTO core.order_status_history (id, tenant_id, order_id, from_status, to_status, actor_type, actor_id, actor_label) VALUES
    (uuidv7(), t, o1, NULL, 'DRAFT', 'USER', rep, NULL),
    (uuidv7(), t, o1, 'DRAFT', 'SUBMITTED', 'USER', rep, NULL),
    (uuidv7(), t, o1, 'SUBMITTED', 'ACCEPTED', 'SYSTEM', NULL, 'system:auto-accept'),
    (uuidv7(), t, o1, 'ACCEPTED', 'PICKING', 'USER', wm, NULL),
    (uuidv7(), t, o1, 'PICKING', 'PACKED', 'USER', wm, NULL),
    (uuidv7(), t, o1, 'PACKED', 'DISPATCHED', 'USER', wm, NULL),
    (uuidv7(), t, o1, 'DISPATCHED', 'PARTIALLY_DELIVERED', 'USER', driver, NULL);
  CALL test_support.post_stock(t, wh, p1, 'RESERVE', 48, 'ORDER', o1, rep);
  CALL test_support.post_stock(t, wh, p2, 'RESERVE', 22, 'ORDER', o1, rep);
  INSERT INTO core.pick_tasks (id, tenant_id, order_id, warehouse_id, assignee_id, status, started_at, completed_at)
    VALUES (pt, t, o1, wh, wm, 'COMPLETED', now() - interval '36 hours', now() - interval '35 hours');
  INSERT INTO core.pick_task_lines (id, tenant_id, pick_task_id, order_id, order_line_id, product_id, qty_to_pick_base, qty_picked_base) VALUES
    (uuidv7(), t, pt, o1, l1, p1, 48, 48), (uuidv7(), t, pt, o1, l3, p2, 20, 20), (uuidv7(), t, pt, o1, l4, p2, 2, 2);
  INSERT INTO core.delivery_trips (id, tenant_id, trip_no, route_id, warehouse_id, driver_id, trip_date, status,
                                   dispatched_at, dispatched_by, returned_at, returned_by, closed_at, closed_by)
    VALUES (trip, t, 'TRIP-' || core.next_document_number('TRIP'), route, wh, driver, today - 1, 'CLOSED',
            now() - interval '1 day', wm, now() - interval '21 hours', driver, now() - interval '20 hours', wm);
  CALL test_support.post_stock(t, wh, p1, 'DISPATCH', 48, 'TRIP', trip, wm);
  CALL test_support.post_stock(t, wh, p2, 'DISPATCH', 22, 'TRIP', trip, wm);
  INSERT INTO core.deliveries (id, tenant_id, trip_id, order_id, stop_sequence, status, invoice_no, invoice_total_minor, currency,
                               occurred_at, received_at, recipient_name)
    VALUES (dlv, t, trip, o1, 1, 'PARTIALLY_DELIVERED',
            'INV-FY2026-' || lpad(core.next_document_number('DELIVERY_INVOICE', 'FY2026')::text, 6, '0'), 460000, 'BDT',
            now() - interval '22 hours', now() - interval '21 hours', 'Rahim');
  INSERT INTO core.delivery_lines (id, tenant_id, order_id, delivery_id, order_line_id, product_id, qty_dispatched_base,
                                   qty_delivered_base, qty_undelivered_base, undelivered_reason, qty_returned_base) VALUES
    (uuidv7(), t, o1, dlv, l1, p1, 48, 40, 8, 'REFUSED', 8),
    (uuidv7(), t, o1, dlv, l3, p2, 20, 20, 0, NULL, 0),
    (uuidv7(), t, o1, dlv, l4, p2, 2, 2, 0, NULL, 0);
  INSERT INTO core.idempotency_keys (id, tenant_id, idem_key, user_id, scope, action_type, delivery_id, trip_id, occurred_at, received_at,
                                     request_method, request_path, request_hash, status, response_status, expires_at)
    VALUES (uuidv7(), t, 'dlv-confirm-'||tag, driver, 'DELIVERY_ACTION', 'CONFIRM', dlv, trip, now() - interval '22 hours',
            now() - interval '21 hours', 'POST', '/api/v1/deliveries/'||dlv||'/confirm', sha256('body'::bytea), 'COMPLETED', 200,
            now() + interval '6 days');
  PERFORM test_support.post_receivable(t, ret, 'INVOICE', 460000, 'INV-FY2026-000001', 'DELIVERY', dlv, driver, today - 1);
  CALL test_support.post_stock(t, wh, p1, 'DELIVERY_RETURN', 8, 'TRIP', trip, wm);

  -- Return of 2 PCS, received over the counter (D39): CUSTOMER_RETURN + CREDIT_NOTE
  INSERT INTO core.returns (id, tenant_id, return_no, retailer_id, order_id, warehouse_id, source, status, reason, requested_by,
                            decided_by, decided_at, received_by, received_at, credit_note_no, credit_total_minor, currency)
    VALUES (rtn, t, 'RET-' || core.next_document_number('RETURN'), ret, o1, wh, 'PORTAL', 'RECEIVED', 'Wrong variant', ruser,
            wm, now() - interval '10 hours', wm, now() - interval '9 hours',
            'CN-FY2026-' || lpad(core.next_document_number('CREDIT_NOTE', 'FY2026')::text, 6, '0'), 18000, 'BDT');
  INSERT INTO core.return_lines (id, tenant_id, order_id, return_id, order_line_id, product_id, qty_base, condition, unit_credit_minor, line_credit_minor)
    VALUES (uuidv7(), t, o1, rtn, l1, p1, 2, 'GOOD', 9000, 18000);
  CALL test_support.post_stock(t, wh, p1, 'CUSTOMER_RETURN', 2, 'RETURN', rtn, wm);
  PERFORM test_support.post_receivable(t, ret, 'CREDIT_NOTE', -18000, 'CN-FY2026-000001', 'RETURN', rtn, wm, today);

  -- Payment recorded by the accountant (VERIFIED at once) and an approved receivable adjustment
  SELECT * INTO e_id, e_at FROM test_support.post_receivable(t, ret, 'PAYMENT', -200000, NULL, 'PAYMENT', pay, acct, today);
  INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference, paid_on, source, status,
                             submitted_by, verified_by, verified_at, receivable_entry_id, receivable_entry_created_at)
    VALUES (pay, t, 'PAY-' || core.next_document_number('PAYMENT'), ret, 'MOBILE_WALLET', 200000, 'BDT', 'TXN-'||tag||'-1', today,
            'ACCOUNTANT', 'VERIFIED', acct, acct, now(), e_id, e_at);
  INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, paid_on, source, status,
                             submitted_by, collected_by, trip_id, occurred_at)
    VALUES (uuidv7(), t, 'PAY-' || core.next_document_number('PAYMENT'), ret, 'CASH', 30000, 'BDT', today, 'FIELD',
            'PENDING_VERIFICATION', driver, driver, trip, now() - interval '22 hours');
  SELECT * INTO e_id, e_at FROM test_support.post_receivable(t, ret, 'ADJUSTMENT', -1000, NULL, 'ADJUSTMENT_REQUEST', rar, owner, today,
                                    'Rounding write-off', owner);
  INSERT INTO core.receivable_adjustment_requests (id, tenant_id, retailer_id, amount_minor, currency, reason, status, requested_by,
                                                   approved_by, decided_at, receivable_entry_id, receivable_entry_created_at)
    VALUES (rar, t, ret, -1000, 'BDT', 'Rounding write-off', 'APPROVED', acct, owner, now(), e_id, e_at);

  -- Order O2: accepted and holding stock (credit exposure, reservation reconciliation)
  INSERT INTO core.orders (id, tenant_id, order_no, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by, status,
                           currency, prices_include_tax, subtotal_minor, total_minor, tax_minor, content_hash, submitted_at, accepted_at)
  VALUES (o2, t, 'SO-' || lpad(core.next_document_number('ORDER')::text, 6, '0'), ret, wh, route, pl, 'PORTAL', ruser, 'ACCEPTED',
          'BDT', true, 100000, 100000, 13043, sha256('o2'::bytea), now() - interval '1 hour', now() - interval '1 hour');
  INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot, unit_factor,
                                qty_ordered, unit_price_minor, tax_category, tax_rate_bp, tax_minor, line_total_minor)
    VALUES (o2l1, t, o2, 1, p1, u1_pcs, 'SOAP-100', 'Soap 100 g', 1, 10, 10000, 'STANDARD', 1500, 13043, 100000);
  INSERT INTO core.order_status_history (id, tenant_id, order_id, from_status, to_status, actor_type, actor_id) VALUES
    (uuidv7(), t, o2, 'SUBMITTED', 'ACCEPTED', 'USER', owner);
  CALL test_support.post_stock(t, wh, p1, 'RESERVE', 10, 'ORDER', o2, ruser);

  -- Cycle count with a variance, approved by the manager (D30): ADJUSTMENT_OUT 2 of P2 (system 478, counted 476)
  INSERT INTO core.stock_counts (id, tenant_id, count_no, warehouse_id, status, counted_by, submitted_at, closed_at)
    VALUES (sc, t, 'SC-' || core.next_document_number('STOCK_COUNT'), wh, 'CLOSED', owner, now(), now());
  INSERT INTO core.stock_count_lines (id, tenant_id, stock_count_id, product_id, system_qty, counted_qty, counted_at)
    VALUES (scl, t, sc, p2, 478, 476, now());
  CALL test_support.post_stock(t, wh, p2, 'ADJUSTMENT_OUT', 2, 'ADJUSTMENT_REQUEST', sar, wm, 'CYCLE_COUNT', wm);
  SELECT id, created_at INTO mv_id, mv_at FROM core.stock_movements WHERE tenant_id = t AND ref_id = sar;
  INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base, reason, system_qty, counted_qty,
                                              stock_count_line_id, status, requested_by, approved_by, decided_at, movement_id, movement_created_at)
    VALUES (sar, t, wh, p2, 'OUT', 2, 'CYCLE_COUNT', 478, 476, scl, 'APPROVED', owner, wm, now(), mv_id, mv_at);
  INSERT INTO core.discrepancies (id, tenant_id, discrepancy_type, ref_type, ref_id, warehouse_id, product_id, qty_base, reason)
    VALUES (disc, t, 'SHORT_PICK', 'PICK_TASK', pt, wh, p1, 1, 'One piece not found');

  -- Exports, notifications, portal cart (Sprints 7-8)
  INSERT INTO core.export_jobs (id, tenant_id, export_type, requested_by) VALUES (uuidv7(), t, 'ORDERS', owner);
  INSERT INTO core.notifications (id, tenant_id, recipient_user_id, channel, template_key, payload)
    VALUES (uuidv7(), t, owner, 'IN_APP', 'order.on_hold', jsonb_build_object('orderId', o2));
  INSERT INTO core.carts (id, tenant_id, retailer_id, user_id, warehouse_id) VALUES (cart, t, ret, ruser, wh);
  INSERT INTO core.cart_items (id, tenant_id, cart_id, product_id, unit_id, qty) VALUES (uuidv7(), t, cart, p1, u1_case, 1);

  INSERT INTO test_support.ids (tenant_id, name, id) VALUES
    (t,'owner',owner),(t,'rep',rep),(t,'wm',wm),(t,'driver',driver),(t,'acct',acct),(t,'ruser',ruser),
    (t,'p1',p1),(t,'p2',p2),(t,'u1_pcs',u1_pcs),(t,'u1_case',u1_case),(t,'u2_pcs',u2_pcs),(t,'wh',wh),(t,'pl',pl),
    (t,'route',route),(t,'ret',ret),(t,'o1',o1),(t,'o2',o2),(t,'l1',l1),(t,'l3',l3),(t,'l4',l4),(t,'trip',trip),
    (t,'dlv',dlv),(t,'rtn',rtn),(t,'pay',pay),(t,'cart',cart),(t,'pt',pt),(t,'cat1',cat1),(t,'cat2',cat2),(t,'imp',imp),
    (t,'sc',sc),(t,'scl',scl),(t,'disc',disc),(t,'dr1',dr1),(t,'dr2',dr2);
END $$;

BEGIN;
CALL test_support.seed_tenant(test_support.tenant_a(), 'a');
COMMIT;
BEGIN;
CALL test_support.seed_tenant(test_support.tenant_b(), 'b');
COMMIT;

-- Every tenant table holds rows for both tenants (so the isolation suite has something to leak).
DO $$
DECLARE r record; n_a bigint; n_b bigint; missing text[] := '{}';
BEGIN
  FOR r IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'core' AND c.relkind IN ('r','p') AND NOT c.relispartition
              AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')
  LOOP
    EXECUTE format('SELECT count(*) FILTER (WHERE tenant_id = $1), count(*) FILTER (WHERE tenant_id = $2) FROM core.%I', r.relname)
      INTO n_a, n_b USING test_support.tenant_a(), test_support.tenant_b();
    IF n_a = 0 OR n_b = 0 THEN missing := missing || r.relname::text; END IF;
  END LOOP;
  PERFORM test_support.ok(cardinality(missing) = 0, 'fixture covers every tenant table for both tenants; missing: ' || array_to_string(missing, ', '));
END $$;
