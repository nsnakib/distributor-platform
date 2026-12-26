-- Sprints 7-8 (DB-7.01 – DB-8.02): statements, adjustments, exports, notifications, dashboards, portal scope.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''

BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);

-- Statement (DB-7.03): opening 50,000 (D-5) + invoice 460,000 (D-1) - credit 18,000 - payment 200,000 - adjustment 1,000.
SELECT test_support.ok((SELECT array_agg(entry_type || ':' || running_balance_minor ORDER BY effective_date, created_at NULLS FIRST)
                          FROM core.retailer_statement(test_support.id(test_support.tenant_a(), 'ret'), current_date - 30, current_date))
                       = ARRAY['OPENING:0','OPENING_BALANCE:50000','INVOICE:510000','CREDIT_NOTE:492000','PAYMENT:292000','ADJUSTMENT:291000'],
  'statement: running balance over all entries');
SELECT test_support.ok((SELECT array_agg(entry_type || ':' || running_balance_minor ORDER BY effective_date, created_at NULLS FIRST)
                          FROM core.retailer_statement(test_support.id(test_support.tenant_a(), 'ret'), current_date, current_date))
                       = ARRAY['OPENING:510000','CREDIT_NOTE:492000','PAYMENT:292000','ADJUSTMENT:291000'],
  'statement: opening balance carries everything before the period');
SELECT test_support.ok((SELECT count(*) FROM core.retailer_statement(test_support.id(test_support.tenant_b(), 'ret'), current_date - 30, current_date)) = 0,
  'statement of another tenant''s retailer returns nothing');

-- Receivable adjustments (D45, D54)
SELECT test_support.throws($$UPDATE core.receivable_adjustment_requests SET approved_by = requested_by$$, '23514',
  'accountant cannot approve own adjustment');
SELECT test_support.throws($$UPDATE core.receivable_adjustment_requests SET receivable_entry_id = NULL$$, '23514',
  'approved adjustment is posted to the ledger');
SELECT test_support.throws($$UPDATE core.receivable_adjustment_requests SET amount_minor = 0$$, '23514', 'adjustment amount is not zero');

-- Exports and notifications (D55)
SELECT test_support.throws($$UPDATE core.export_jobs SET status = 'COMPLETED', finished_at = now()$$, '23514', 'completed export has a file and expiry');
SELECT test_support.throws($$UPDATE core.export_jobs SET status = 'FAILED'$$, '23514', 'failed export has an error message');
SELECT test_support.throws($$UPDATE core.notifications SET status = 'READ'$$, '23514', 'READ notification has read_at');
INSERT INTO core.notifications (id, tenant_id, recipient_user_id, channel, template_key, payload, source_event_id)
VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'owner'), 'EMAIL', 't', '{}', '0190a000-0000-7000-8000-0000000000e1');
SELECT test_support.throws($$INSERT INTO core.notifications (id, tenant_id, recipient_user_id, channel, template_key, payload, source_event_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'owner'), 'EMAIL', 't', '{}',
          '0190a000-0000-7000-8000-0000000000e1')$$, '23505', 'one notification per event, recipient and channel (exactly-once fan-out)');

-- Dashboards (DB-7.02)
SELECT test_support.ok((SELECT order_count FROM core.dashboard_orders_by_status(now() - interval '7 days', now() + interval '1 minute')
                         WHERE status = 'PARTIALLY_DELIVERED') = 1, 'dashboard: orders by status');
SELECT test_support.ok((SELECT count(*) FROM core.dashboard_orders_by_status(now() - interval '7 days', now())) = 11,
  'dashboard: every non-draft status listed, zero rows included');
SELECT test_support.ok((SELECT row(total_outstanding_minor, pending_payments, pending_payments_minor)::text
                          FROM core.dashboard_receivables_summary()) = '(291000,1,30000)', 'dashboard: receivables summary');
SELECT test_support.ok((SELECT pending FROM core.dashboard_pending_work() WHERE item = 'payments_to_verify') = 1, 'dashboard: pending work');
SELECT test_support.ok((SELECT count(*) FROM core.dashboard_low_stock(test_support.id(test_support.tenant_a(), 'wh'), 500)) = 1,
  'dashboard: low stock below threshold');
ROLLBACK;

-- Portal (DB-8.01, DB-8.02): carts are per retailer user; every portal path is tenant- and retailer-scoped.
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.throws($$INSERT INTO core.carts (id, tenant_id, retailer_id, user_id, warehouse_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), test_support.id(test_support.tenant_a(), 'ruser'),
          test_support.id(test_support.tenant_a(), 'wh'))$$, '23505', 'one active cart per retailer user');
INSERT INTO core.retailers (id, tenant_id, code, name, country_code, route_id, currency)
VALUES ('0190a000-0000-7000-8000-0000000000f2', test_support.tenant_a(), 'RT-OTHER', 'Other shop', 'BD',
        test_support.id(test_support.tenant_a(), 'route'), 'BDT');
SELECT test_support.throws($$INSERT INTO core.carts (id, tenant_id, retailer_id, user_id, warehouse_id)
  VALUES (uuidv7(), test_support.tenant_a(), '0190a000-0000-7000-8000-0000000000f2', test_support.id(test_support.tenant_a(), 'rep'),
          test_support.id(test_support.tenant_a(), 'wh'))$$, '23503', 'a cart belongs to a login of its own retailer');
SELECT test_support.throws($$UPDATE core.carts SET status = 'CONVERTED'$$, '23514', 'converted cart points at its order');
SELECT test_support.throws($$INSERT INTO core.cart_items (id, tenant_id, cart_id, product_id, unit_id, qty)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'cart'), test_support.id(test_support.tenant_a(), 'p2'),
          test_support.id(test_support.tenant_a(), 'u1_case'), 1)$$, '23503', 'cart unit must belong to the product');
DELETE FROM core.carts WHERE id = test_support.id(test_support.tenant_a(), 'cart');
SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM core.cart_items WHERE cart_id = test_support.id(test_support.tenant_a(), 'cart')),
  'deleting a cart removes its items (only draft children cascade)');

-- Portal read paths, parameterised by the logged-in retailer (service adds retailer_id; RLS adds tenant).
SELECT test_support.ok((SELECT count(*) FROM core.orders WHERE retailer_id = test_support.id(test_support.tenant_b(), 'ret')) = 0,
  'portal order history: another tenant''s retailer id returns nothing');
SELECT test_support.ok((SELECT count(*) FROM core.receivable_entries WHERE retailer_id = test_support.id(test_support.tenant_b(), 'ret')) = 0,
  'portal balance: another tenant''s ledger is invisible');
SELECT test_support.ok((SELECT count(*) FROM core.returns WHERE retailer_id = test_support.id(test_support.tenant_b(), 'ret')) = 0,
  'portal returns: another tenant''s returns are invisible');
SELECT test_support.ok((SELECT count(*) FROM core.orders WHERE retailer_id = '0190a000-0000-7000-8000-0000000000f2') = 0,
  'portal order history: a retailer sees none of another retailer''s orders');
ROLLBACK;
