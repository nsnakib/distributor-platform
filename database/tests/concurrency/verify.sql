-- Assertions after the concurrent runs.
\set ON_ERROR_STOP on
-- Stock: fixture had P1 available 952, P2 available 476. 32 x 60 attempts per product exceed both.
SELECT test_support.ok((SELECT bool_and(available = 0 AND reserved = on_hand) FROM core.stock_balances
                         WHERE tenant_id = test_support.tenant_a() AND warehouse_id = test_support.id(test_support.tenant_a(), 'wh')),
  'stock: every unit sold exactly once, nothing oversold (reserved = on_hand, available 0)');
SELECT test_support.ok((SELECT count(*) FROM core.stock_movements WHERE tenant_id = test_support.tenant_a() AND movement_type = 'RESERVE'
                         AND ref_type = 'ORDER' AND created_at > now() - interval '10 minutes') >= 952 + 476 - 70,
  'stock: the concurrent reservations were written to the ledger');
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', test_support.tenant_a()::text, true);
SELECT test_support.ok((SELECT count(*) FROM core.stock_reconciliation()) = 0, 'stock: ledger and balances still reconcile after the race');
ROLLBACK;
SELECT test_support.ok((SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()) = 0,
  'stock: zero deadlocks with mixed product orders (canonical lock order works)');

-- Credit: room under the limit is 2,000,000 - 291,000 balance - 100,000 open = 1,609,000 -> 5 orders of 300,000.
SELECT test_support.ok((SELECT count(*) FROM core.orders WHERE tenant_id = test_support.tenant_a() AND order_no LIKE 'SO-C%' AND status = 'ACCEPTED') = 5,
  'credit: exactly 5 concurrent orders accepted; the rest went ON_HOLD (no double-spend of credit)');
SELECT test_support.ok((SELECT count(*) FROM core.orders WHERE tenant_id = test_support.tenant_a() AND order_no LIKE 'SO-C%') = 100,
  'credit: all 100 concurrent submits completed');
SELECT test_support.ok((SELECT count(DISTINCT order_no) FROM core.orders WHERE tenant_id = test_support.tenant_a()) =
                       (SELECT count(*) FROM core.orders WHERE tenant_id = test_support.tenant_a() AND order_no IS NOT NULL),
  'numbering: concurrent submits never got the same order number');
