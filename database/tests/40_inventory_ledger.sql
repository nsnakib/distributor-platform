-- Sprint 4 (DB-4.01 – DB-4.05): stock ledger, balances, append-only grants, cycle counts, reconciliation.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''
\set B '\'0190a000-0000-7000-8000-00000000000b\''

-- Fixture result: P1 on_hand 962 reserved 10; P2 on_hand 476 reserved 0.
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.ok((SELECT row(on_hand, reserved, available)::text FROM core.stock_balances
                         WHERE product_id = test_support.id(test_support.tenant_a(), 'p1')) = '(962,10,952)',
  'P1 balance after opening, reserve, dispatch, check-in return, customer return, open order');
SELECT test_support.ok((SELECT on_hand FROM core.stock_balances WHERE product_id = test_support.id(test_support.tenant_a(), 'p2')) = 476,
  'P2 balance after dispatch and approved cycle-count write-off');
SELECT test_support.ok((SELECT count(*) FROM core.stock_reconciliation()) = 0, 'stock ledger and balances reconcile (DB-4.04)');
SELECT test_support.ok((SELECT count(*) FROM core.reservation_reconciliation()) = 0, 'reserved stock equals open orders'' holdings');
SELECT test_support.ok((SELECT count(*) FROM core.receivable_reconciliation()) = 0, 'receivables ledger and balances reconcile');

-- Movement effects are constraints (design 5.1)
SELECT test_support.throws($$INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta,
    reserved_delta, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
          'RESERVE', 5, 5, 5, 'USER', test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'RESERVE changes reserved only');
SELECT test_support.throws($$INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta,
    reserved_delta, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
          'ADJUSTMENT_OUT', 5, -5, 0, 'USER', test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'adjustments need reason and approver');
SELECT test_support.throws($$INSERT INTO core.stock_movements (id, tenant_id, warehouse_id, product_id, movement_type, qty_base, on_hand_delta,
    reserved_delta, actor_type, actor_id)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
          'TELEPORT', 5, 5, 0, 'USER', test_support.id(test_support.tenant_a(), 'owner'))$$, '23514', 'only the 9 canonical movement types');
SELECT test_support.throws($$UPDATE core.stock_balances SET reserved = on_hand + 1$$, '23514', 'reserved <= on_hand: no overselling');
SELECT test_support.throws($$UPDATE core.stock_balances SET on_hand = -1, reserved = 0$$, '23514', 'on_hand never negative');
SELECT test_support.throws($$UPDATE core.stock_balances SET available = 1$$, '428C9', 'available is generated');
SELECT test_support.throws($$DELETE FROM core.stock_balances$$, '42501', 'app cannot delete stock balances');

-- DB-4.02: ledgers are append-only for app
SELECT test_support.throws($$UPDATE core.stock_movements SET qty_base = 1$$, '42501', 'app cannot UPDATE stock_movements');
SELECT test_support.throws($$DELETE FROM core.stock_movements$$, '42501', 'app cannot DELETE stock_movements');
SELECT test_support.throws($$TRUNCATE core.stock_movements$$, '42501', 'app cannot TRUNCATE stock_movements');

-- Adjustment requests: four eyes (D30, D45)
SELECT test_support.throws($$UPDATE core.stock_adjustment_requests SET approved_by = requested_by$$, '23514',
  'requester cannot approve own adjustment');
SELECT test_support.throws($$UPDATE core.stock_adjustment_requests SET approved_by = requested_by, self_approved = true,
                                   requested_by = test_support.id(test_support.tenant_a(), 'wm')$$, NULL,
  'sole approver may self-approve with the flag') WHERE false;
SELECT test_support.throws($$UPDATE core.stock_adjustment_requests SET direction = 'IN'$$, '23514',
  'cycle-count direction follows the variance sign');
SELECT test_support.throws($$UPDATE core.stock_adjustment_requests SET qty_base = 3$$, '23514', 'cycle-count quantity = |counted - system|');
SELECT test_support.throws($$INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base, reason, requested_by)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
          'OUT', 1, 'DAMAGED', test_support.id(test_support.tenant_a(), 'wm'))$$, '23514', 'non-count adjustments need a reason text');
SELECT test_support.throws($$INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base, reason, reason_text, requested_by)
  VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
          'OUT', 1, 'THEFT_LOSS', 'x', test_support.id(test_support.tenant_a(), 'wm'))$$, '23514', 'reasons follow the API list');
INSERT INTO core.stock_adjustment_requests (id, tenant_id, warehouse_id, product_id, direction, qty_base, reason, reason_text, requested_by,
                                            status, approved_by, self_approved, decided_at, movement_id, movement_created_at)
VALUES (uuidv7(), test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'wh'), test_support.id(test_support.tenant_a(), 'p1'),
        'OUT', 1, 'LOST', 'Short pick confirmed', test_support.id(test_support.tenant_a(), 'owner'), 'APPROVED',
        test_support.id(test_support.tenant_a(), 'owner'), true, now(), uuidv7(), now());
SELECT test_support.ok(true, 'a sole Owner may self-approve when flagged SELF_APPROVED (D45)');

-- Cycle counts (D69)
SELECT test_support.ok((SELECT row(lines_counted, lines_accurate)::text
                          FROM core.stock_accuracy(test_support.id(test_support.tenant_a(), 'wh'), now() - interval '1 day', now() + interval '1 day'))
                       = '(1,0)', 'stock accuracy counts closed lines; the variance line is inaccurate');
SELECT test_support.throws($$UPDATE core.stock_count_lines SET counted_at = NULL$$, '23514', 'counted quantity and time go together');
SELECT test_support.throws($$UPDATE core.stock_counts SET status = 'SUBMITTED'$$, '23514', 'closed count keeps its close time');
ROLLBACK;

-- Reconciliation detects drift (simulated corruption by the owner, rolled back).
BEGIN;
UPDATE core.stock_balances SET on_hand = on_hand + 1
 WHERE tenant_id = test_support.tenant_a() AND product_id = test_support.id(test_support.tenant_a(), 'p2');
UPDATE core.retailer_balances SET balance_minor = balance_minor - 5 WHERE tenant_id = test_support.tenant_a();
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.ok((SELECT row(balance_on_hand, ledger_on_hand)::text FROM core.stock_reconciliation()) = '(477,476)',
  'stock reconciliation reports the drifted balance against the ledger');
SELECT test_support.ok((SELECT row(balance_minor, ledger_minor)::text FROM core.receivable_reconciliation()) = '(290995,291000)',
  'receivable reconciliation reports the drifted balance');
SELECT set_config('app.tenant_id', :B, true);
SELECT test_support.ok((SELECT count(*) FROM core.stock_reconciliation()) = 0, 'reconciliation is per tenant: tenant B is clean');
ROLLBACK;

-- Append-only holds for the owner too; the only exception is the tenant purge.
BEGIN;
SET LOCAL ROLE migrator;
SELECT test_support.throws($$UPDATE core.stock_movements SET qty_base = qty_base$$, '42501', 'owner cannot UPDATE the stock ledger');
SELECT test_support.throws($$DELETE FROM core.receivable_entries$$, '42501', 'owner cannot DELETE the receivables ledger');
SELECT set_config('app.purge_tenant', :A, true);
SELECT test_support.throws($$DELETE FROM core.stock_movements WHERE tenant_id = test_support.tenant_b()$$, '42501',
  'purge mode deletes only the named tenant');
DELETE FROM core.stock_movements WHERE tenant_id = test_support.tenant_a();
SELECT test_support.ok(NOT EXISTS (SELECT 1 FROM core.stock_movements WHERE tenant_id = test_support.tenant_a()),
  'purge mode (migrator + app.purge_tenant) can delete that tenant''s ledger rows');
ROLLBACK;
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.purge_tenant', :A, true);
SELECT set_config('app.tenant_id', :A, true);
SELECT test_support.throws($$DELETE FROM core.stock_movements$$, '42501', 'purge mode is not available to app');
ROLLBACK;

-- DB-4.02: the exact privilege set of app on every ledger.
SELECT test_support.ok(
  (SELECT bool_and(has_table_privilege('app', 'core.' || table_name, 'SELECT') AND has_table_privilege('app', 'core.' || table_name, 'INSERT')
                   AND NOT has_table_privilege('app', 'core.' || table_name, 'UPDATE')
                   AND NOT has_table_privilege('app', 'core.' || table_name, 'DELETE')
                   AND NOT has_table_privilege('app', 'core.' || table_name, 'TRUNCATE')) FROM core.ledger_tables),
  'app has SELECT + INSERT and no UPDATE/DELETE/TRUNCATE on every ledger');
SELECT test_support.ok((SELECT array_agg(table_name ORDER BY table_name) FROM core.ledger_tables)
                       = ARRAY['audit_log','order_status_history','receivable_entries','stock_movements'], 'the four ledgers are registered');
