-- Sprints 5-6 (DB-5.01 – DB-6.04): picking, trips, deliveries, delivery lines, returns, payments, check-in.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''

BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);

-- Picking (DB-5.01, DB-5.03)
SELECT test_support.throws($$UPDATE core.pick_task_lines SET qty_picked_base = qty_to_pick_base + 1$$, '23514', 'picked <= to pick');
SELECT test_support.throws($$UPDATE core.pick_task_lines SET qty_picked_base = 0$$, '23514', 'short pick needs a reason');
UPDATE core.pick_task_lines SET qty_picked_base = 0, short_reason = 'NOT_FOUND'
 WHERE order_line_id = test_support.id(test_support.tenant_a(), 'l4');
SELECT test_support.ok(true, 'short pick with a reason is accepted');
SELECT test_support.throws($$INSERT INTO core.pick_task_lines (id, tenant_id, pick_task_id, order_id, order_line_id, product_id, qty_to_pick_base)
  SELECT uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'pt'), test_support.id(test_support.tenant_a(), 'o1'),
         id, product_id, 1 FROM core.order_lines WHERE order_id = test_support.id(test_support.tenant_a(), 'o2')$$, '23503',
  'a pick task cannot pick a line of another order');
INSERT INTO core.pick_tasks (id, tenant_id, order_id, warehouse_id) VALUES
  (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o2'), test_support.id(test_support.tenant_a(), 'wh'));
SELECT test_support.throws($$INSERT INTO core.pick_tasks (id, tenant_id, order_id, warehouse_id) VALUES
  (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o2'), test_support.id(test_support.tenant_a(), 'wh'))$$,
  '23505', 'one active pick task per order');
SELECT test_support.throws($$UPDATE core.pick_tasks SET status = 'COMPLETED' WHERE order_id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'completed task has start and completion times');

-- Trips and deliveries (DB-5.02)
SELECT test_support.throws($$UPDATE core.delivery_trips SET closed_at = NULL$$, '23514', 'CLOSED trip records who checked it in and when');
SELECT test_support.throws($$UPDATE core.deliveries SET invoice_no = NULL$$, '23514', 'a (partly) delivered stop has its invoice');
SELECT test_support.throws($$UPDATE core.deliveries SET status = 'FAILED', invoice_no = NULL, invoice_total_minor = NULL$$, '23514',
  'FAILED needs a failure reason');
SELECT test_support.throws($$UPDATE core.deliveries SET status = 'FAILED', invoice_no = NULL, invoice_total_minor = NULL, failure_reason = 'REFUSED'$$,
  '23514', 'failure reasons follow the API list');
INSERT INTO core.deliveries (id, tenant_id, trip_id, order_id, attempt_no, currency) VALUES
  (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'trip'), test_support.id(test_support.tenant_a(), 'o2'), 1, 'BDT');
SELECT test_support.throws($$INSERT INTO core.deliveries (id, tenant_id, trip_id, order_id, attempt_no, currency) VALUES
  (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'trip'), test_support.id(test_support.tenant_a(), 'o2'), 2, 'BDT')$$,
  '23505', 'one PENDING delivery per order');
SELECT test_support.throws($$UPDATE core.deliveries SET invoice_no = 'INV-FY2026-009999'
  WHERE order_id = test_support.id(test_support.tenant_a(), 'o2')$$, '23514', 'pending delivery has no invoice');

-- Delivery lines (DB-6.01) and check-in (DB-6.04, D24)
SELECT test_support.throws($$UPDATE core.delivery_lines SET qty_delivered_base = qty_delivered_base - 1$$, '23514',
  'delivered + undelivered = dispatched');
SELECT test_support.throws($$UPDATE core.delivery_lines SET qty_returned_base = qty_undelivered_base + 1$$, '23514',
  'cannot count back more than was undelivered');
SELECT test_support.throws($$UPDATE core.delivery_lines SET undelivered_reason = NULL WHERE qty_undelivered_base > 0$$, '23514',
  'undelivered quantity needs a reason');
SELECT test_support.ok((SELECT row(expected_back_base, counted_base, variance_base)::text
                          FROM core.trip_checkin_variances(test_support.id(test_support.tenant_a(), 'trip'))
                         WHERE product_id = test_support.id(test_support.tenant_a(), 'p1')) = '(8,8,0)',
  'check-in: 8 refused pieces expected back and counted, no variance');
UPDATE core.delivery_lines SET qty_returned_base = 6 WHERE order_line_id = test_support.id(test_support.tenant_a(), 'l1');
SELECT test_support.ok((SELECT variance_base FROM core.trip_checkin_variances(test_support.id(test_support.tenant_a(), 'trip'))
                         WHERE product_id = test_support.id(test_support.tenant_a(), 'p1')) = -2,
  'check-in: 2 pieces missing shows as a variance (CHECK_IN_VARIANCE)');

-- Returns (DB-6.02; D26, D65)
SELECT test_support.throws($$UPDATE core.returns SET decided_by = requested_by$$, '23514', 'return approver differs from requester (D65)');
SELECT test_support.throws($$UPDATE core.returns SET credit_note_no = NULL$$, '23514', 'RECEIVED return has its credit note');
SELECT test_support.throws($$UPDATE core.return_lines SET line_credit_minor = line_credit_minor + 1$$, '23514', 'line credit = qty x unit credit');
SELECT test_support.throws($$INSERT INTO core.return_lines (id, tenant_id, order_id, return_id, order_line_id, product_id, qty_base, condition,
    unit_credit_minor, line_credit_minor)
  SELECT uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o1'), test_support.id(test_support.tenant_a(), 'rtn'),
         id, product_id, 1, 'DAMAGED', 1, 1 FROM core.order_lines WHERE order_id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23503', 'a return line must come from the returned order');
SELECT test_support.throws($$INSERT INTO core.returns (id, tenant_id, return_no, retailer_id, order_id, warehouse_id, source, reason, requested_by, currency)
  VALUES (uuidv7(), test_support.tenant_a(), 'RET-99', test_support.id(test_support.tenant_a(), 'ret'), test_support.id(test_support.tenant_a(), 'o1'),
          test_support.id(test_support.tenant_a(), 'wh'), 'VISIT', 'x', test_support.id(test_support.tenant_a(), 'driver'), 'BDT')$$,
  '23514', 'a visit return travels on a trip');

-- Payments (DB-6.03; D32, D33)
SELECT test_support.throws($$INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, paid_on, source, status,
    submitted_by, collected_by, occurred_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'PAY-90', test_support.id(test_support.tenant_a(), 'ret'), 'BANK_TRANSFER', 1, 'BDT', current_date,
          'FIELD', 'PENDING_VERIFICATION', test_support.id(test_support.tenant_a(), 'driver'), test_support.id(test_support.tenant_a(), 'driver'), now())$$,
  '23514', 'field collections are cash or cheque');
SELECT test_support.throws($$UPDATE core.payments SET status = 'VERIFIED', verified_by = collected_by, verified_at = now(),
    receivable_entry_id = uuidv7(), receivable_entry_created_at = now() WHERE source = 'FIELD'$$, '23514',
  'the collector cannot verify their own collection');
SELECT test_support.throws($$UPDATE core.payments SET status = 'VERIFIED', verified_by = test_support.id(test_support.tenant_a(), 'acct'),
    verified_at = now() WHERE source = 'FIELD'$$, '23514', 'VERIFIED payment is posted to the ledger in the same change');
SELECT test_support.throws($$INSERT INTO core.payments (id, tenant_id, payment_no, retailer_id, method, amount_minor, currency, reference, paid_on, source,
    status, submitted_by)
  VALUES (uuidv7(), test_support.tenant_a(), 'PAY-91', test_support.id(test_support.tenant_a(), 'ret'), 'MOBILE_WALLET', 1, 'BDT', 'TXN-a-1',
          current_date, 'PORTAL', 'PENDING_VERIFICATION', test_support.id(test_support.tenant_a(), 'ruser'))$$, '23505',
  'the same payment reference cannot be submitted twice');
SELECT test_support.throws($$UPDATE core.payments SET method = 'MOBILE_MONEY'$$, '23514', 'payment methods follow the API list');
ROLLBACK;
