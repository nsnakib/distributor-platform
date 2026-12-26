-- Run every reconciliation for every tenant, as app under RLS (what the nightly job does).
-- Fails if any tenant's balances disagree with its ledgers.
\set ON_ERROR_STOP on
DO $$
DECLARE t uuid; n_t int := 0; s bigint; r bigint; rr bigint;
BEGIN
  FOR t IN SELECT id FROM core.tenants ORDER BY id LOOP
    SET LOCAL ROLE app;
    PERFORM set_config('app.tenant_id', t::text, true);
    SELECT count(*) INTO s FROM core.stock_reconciliation();
    SELECT count(*) INTO r FROM core.receivable_reconciliation();
    SELECT count(*) INTO rr FROM core.reservation_reconciliation();
    RESET ROLE;
    IF s + r + rr > 0 THEN
      RAISE EXCEPTION 'tenant %: % stock, % receivable, % reservation mismatches', t, s, r, rr;
    END IF;
    n_t := n_t + 1;
  END LOOP;
  RAISE NOTICE 'ok - % tenants reconcile (stock, reservations, receivables)', n_t;
END $$;
SELECT (SELECT count(*) FROM core.tenants) AS tenants, (SELECT count(*) FROM core.products) AS products,
       (SELECT count(*) FROM core.retailers) AS retailers, (SELECT count(*) FROM core.orders) AS orders,
       (SELECT count(*) FROM core.order_lines) AS order_lines, (SELECT count(*) FROM core.stock_movements) AS stock_movements,
       (SELECT count(*) FROM core.receivable_entries) AS receivable_entries;
