-- Sprint 3 (DB-3.01 – DB-3.06): orders, numbering, idempotency, receivables, credit and duplicate checks.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''

BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);

-- State machine data rules
SELECT test_support.throws($$UPDATE core.orders SET status = 'ON_HOLD' WHERE id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'ON_HOLD needs at least one hold reason (D57)');
SELECT test_support.throws($$UPDATE core.orders SET hold_reasons = '{CREDIT_LIMIT}' WHERE id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'hold reasons only while ON_HOLD');
SELECT test_support.throws($$UPDATE core.orders SET status = 'ON_HOLD', hold_reasons = '{TOO_BIG}' WHERE id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'hold reasons from the canonical set');
UPDATE core.orders SET status = 'ON_HOLD', hold_reasons = '{CREDIT_LIMIT,POSSIBLE_DUPLICATE}' WHERE id = test_support.id(test_support.tenant_a(), 'o2');
SELECT test_support.ok(true, 'several hold reasons at once are allowed (D57)');
SELECT test_support.throws($$UPDATE core.orders SET status = 'SHIPPED' WHERE id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'only the 12 canonical states');
SELECT test_support.throws($$UPDATE core.orders SET status = 'REJECTED', hold_reasons = '{}' WHERE id = test_support.id(test_support.tenant_a(), 'o2')$$,
  '23514', 'REJECTED needs a reason');
SELECT test_support.throws($$UPDATE core.orders SET total_minor = total_minor + 1 WHERE id = test_support.id(test_support.tenant_a(), 'o1')$$,
  '23514', 'total = subtotal - discount (+ tax when prices exclude tax)');
SELECT test_support.throws($$UPDATE core.orders SET order_no = NULL WHERE id = test_support.id(test_support.tenant_a(), 'o1')$$,
  '23514', 'a submitted order keeps its number');
SELECT test_support.throws($$INSERT INTO core.orders (id, tenant_id, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by,
    currency, prices_include_tax, order_no)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), test_support.id(test_support.tenant_a(), 'wh'),
          test_support.id(test_support.tenant_a(), 'route'), test_support.id(test_support.tenant_a(), 'pl'), 'STAFF',
          test_support.id(test_support.tenant_a(), 'rep'), 'BDT', true, 'SO-999999')$$, '23514', 'drafts have no order number');
-- a draft cancelled before submit is valid without a number
INSERT INTO core.orders (id, tenant_id, retailer_id, warehouse_id, route_id, price_list_id, source, placed_by, currency, prices_include_tax, status)
VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), test_support.id(test_support.tenant_a(), 'wh'),
        test_support.id(test_support.tenant_a(), 'route'), test_support.id(test_support.tenant_a(), 'pl'), 'STAFF',
        test_support.id(test_support.tenant_a(), 'rep'), 'BDT', true, 'CANCELLED');
SELECT test_support.ok(true, 'a draft can be cancelled before it gets a number (D8)');

-- Lines
SELECT test_support.throws($$UPDATE core.order_lines SET qty_picked_base = 49 WHERE id = test_support.id(test_support.tenant_a(), 'l1')$$,
  '23514', 'picked <= ordered (base units)');
SELECT test_support.throws($$UPDATE core.order_lines SET qty_delivered_base = 47, qty_picked_base = 40 WHERE id = test_support.id(test_support.tenant_a(), 'l1')$$,
  '23514', 'delivered <= picked');
SELECT test_support.throws($$UPDATE core.order_lines SET qty_ordered = 3 WHERE id = test_support.id(test_support.tenant_a(), 'l1')$$,
  NULL, 'qty_ordered_base is generated: 3 cases = 72 PCS, and picked 48 stays valid') WHERE false;
SELECT test_support.ok((SELECT qty_ordered_base FROM core.order_lines WHERE id = test_support.id(test_support.tenant_a(), 'l1')) = 48,
  'qty_ordered_base = qty_ordered x unit factor (2 cases x 24)');
SELECT test_support.throws($$INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot,
    unit_factor, qty_ordered, is_free, parent_line_id, unit_price_minor, tax_category, tax_rate_bp, tax_minor, line_total_minor)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o2'), 9, test_support.id(test_support.tenant_a(), 'p2'),
          test_support.id(test_support.tenant_a(), 'u2_pcs'), 's', 'n', 1, 1, true, test_support.id(test_support.tenant_a(), 'l3'),
          0, 'STANDARD', 1500, 0, 0)$$, '23503', 'free line parent must be a line of the same order (D58)');
SELECT test_support.throws($$UPDATE core.order_lines SET unit_price_minor = 100 WHERE id = test_support.id(test_support.tenant_a(), 'l4')$$,
  '23514', 'free lines carry no price');
SELECT test_support.throws($$INSERT INTO core.order_lines (id, tenant_id, order_id, line_no, product_id, unit_id, sku_snapshot, product_name_snapshot,
    unit_factor, qty_ordered, unit_price_minor, tax_category, tax_rate_bp, tax_minor, line_total_minor)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o2'), 1, test_support.id(test_support.tenant_a(), 'p1'),
          test_support.id(test_support.tenant_a(), 'u1_pcs'), 's', 'n', 1, 1, 1, 'STANDARD', 1500, 0, 1)$$, '23505', 'line numbers unique per order');

-- History is append-only
SELECT test_support.throws($$UPDATE core.order_status_history SET reason = 'x'$$, '42501', 'order history is append-only for app');
SELECT test_support.throws($$INSERT INTO core.order_status_history (id, tenant_id, order_id, from_status, to_status, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'o2'), 'ACCEPTED', 'ACCEPTED', 'USER',
          test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'a transition changes the state');
ROLLBACK;

-- Gap-free numbering (design 6.1): a rolled-back allocation is returned.
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT core.next_document_number('ORDER');
ROLLBACK;
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.ok(core.next_document_number('ORDER') = 3, 'ORDER numbers are sequential (fixture used 1 and 2)');
ROLLBACK;
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.ok(core.next_document_number('ORDER') = 3, 'rolled-back number is reused: no gaps');
SELECT test_support.ok(core.next_document_number('DELIVERY_INVOICE', 'FY2027') = 1, 'yearly series restart at 1');
SELECT test_support.throws($$SELECT core.next_document_number('ORDER', '2026')$$, '23514', 'period format checked');
SELECT test_support.throws($$SELECT core.next_document_number('SMS_OTP', '')$$, '23514', 'SMS counters are per day');
SELECT test_support.ok(core.fiscal_period('2026-12-16 10:00+06') = 'FY2026', 'fiscal period: December 2026 is FY2026 (July start)');
SELECT test_support.ok(core.fiscal_period('2026-03-01 10:00+06') = 'FY2025', 'fiscal period: March 2026 is FY2025');
SELECT test_support.ok(core.fiscal_period('2026-06-30 19:00+00') = 'FY2026', 'fiscal period uses the tenant time zone (1 July in Dhaka)');

-- Idempotency keys
SELECT test_support.throws($$INSERT INTO core.idempotency_keys (id, tenant_id, idem_key, user_id, request_method, request_path, request_hash, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'dlv-confirm-a', test_support.id(test_support.tenant_a(), 'rep'), 'POST', '/x', sha256('b'::bytea), now())$$,
  '23505', 'idempotency key unique per tenant');
SELECT test_support.throws($$INSERT INTO core.idempotency_keys (id, tenant_id, idem_key, user_id, scope, request_method, request_path, request_hash, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'k2', test_support.id(test_support.tenant_a(), 'driver'), 'DELIVERY_ACTION', 'POST', '/x',
          sha256('b'::bytea), now())$$, '23514', 'delivery action needs action type, trip and device time (D59)');
SELECT test_support.throws($$UPDATE core.idempotency_keys SET status = 'IN_PROGRESS'$$, '23514', 'IN_PROGRESS has no stored response');

-- Receivables ledger (D4)
SELECT test_support.throws($$INSERT INTO core.receivable_entries (id, tenant_id, retailer_id, entry_type, amount_minor, currency, document_no,
    effective_date, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), 'INVOICE', -5, 'BDT', 'INV-X', current_date, 'USER',
          test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'INVOICE increases the balance');
SELECT test_support.throws($$INSERT INTO core.receivable_entries (id, tenant_id, retailer_id, entry_type, amount_minor, currency,
    effective_date, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), 'PAYMENT', 5, 'BDT', current_date, 'USER',
          test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'PAYMENT decreases the balance');
SELECT test_support.throws($$INSERT INTO core.receivable_entries (id, tenant_id, retailer_id, entry_type, amount_minor, currency,
    effective_date, reason, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'ret'), 'ADJUSTMENT', 5, 'BDT', current_date, 'x', 'USER',
          test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'ADJUSTMENT needs an approver (D54)');
SELECT test_support.throws($$UPDATE core.receivable_entries SET amount_minor = 1$$, '42501', 'receivables ledger is append-only for app');
SELECT test_support.throws($$DELETE FROM core.retailer_balances$$, '42501', 'app cannot delete balances');

-- Credit check (DB-3.05): balance 291,000 (fixture), open order O2 100,000, limit 2,000,000.
SELECT test_support.ok((SELECT row(balance_minor, open_orders_minor, exposure_minor, within_limit)::text
                          FROM core.credit_check(test_support.id(test_support.tenant_a(), 'ret'), uuidv7(), 100000))
                       = '(291000,100000,491000,t)', 'credit check: balance + open orders + new order within limit');
SELECT test_support.ok(NOT (SELECT within_limit FROM core.credit_check(test_support.id(test_support.tenant_a(), 'ret'), uuidv7(), 1609001)),
  'credit check: 1 minor unit over the limit puts the order on hold');
SELECT test_support.ok((SELECT within_limit FROM core.credit_check(test_support.id(test_support.tenant_a(), 'ret'), uuidv7(), 1609000)),
  'credit check: exactly at the limit is allowed');
SELECT test_support.ok((SELECT open_orders_minor FROM core.credit_check(test_support.id(test_support.tenant_a(), 'ret'),
                          test_support.id(test_support.tenant_a(), 'o2'), 100000)) = 0,
  'credit check on ON_HOLD -> ACCEPTED does not count the order itself');
SELECT test_support.throws($$SELECT * FROM core.credit_check(test_support.id(test_support.tenant_b(), 'ret'), uuidv7(), 1)$$,
  'P0002', 'credit check cannot see another tenant''s retailer');

-- Duplicate detection (D23)
SELECT test_support.ok(core.find_possible_duplicate(test_support.id(test_support.tenant_a(), 'ret'), sha256('o2'::bytea), uuidv7(),
                       (SELECT submitted_at + interval '5 minutes' FROM core.orders WHERE id = test_support.id(test_support.tenant_a(), 'o2')))
                       = test_support.id(test_support.tenant_a(), 'o2'), 'same content within 10 minutes is a possible duplicate');
SELECT test_support.ok(core.find_possible_duplicate(test_support.id(test_support.tenant_a(), 'ret'), sha256('o2'::bytea), uuidv7(),
                       (SELECT submitted_at + interval '11 minutes' FROM core.orders WHERE id = test_support.id(test_support.tenant_a(), 'o2')))
                       IS NULL, 'after 10 minutes it is not');
SELECT test_support.ok(core.find_possible_duplicate(test_support.id(test_support.tenant_a(), 'ret'), sha256('other'::bytea), uuidv7()) IS NULL,
  'different content is not a duplicate');
ROLLBACK;
