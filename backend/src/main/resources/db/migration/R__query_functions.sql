-- Repeatable migration: database-side queries the backend calls. Re-applied whenever this file changes.
-- Every function is SECURITY INVOKER (the default): it runs as app, under RLS, inside the caller's
-- transaction, so tenant isolation is exactly the same as for hand-written repository queries.
-- Owners: DBMS lead (queries, indexes, plans) and Backend lead (callers). Contract changes = new function name.

-- ---------------------------------------------------------------------------------------------------
-- Document numbers (design 6.1, 6.3; DB-3.01). Gap-free: runs inside the business transaction, so a
-- rollback returns the number. Locks only the (tenant, type, period) counter row until commit.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.next_document_number(p_counter_type text, p_period text DEFAULT '')
  RETURNS bigint
  LANGUAGE sql VOLATILE
  SET search_path = pg_catalog
AS $$
  INSERT INTO core.order_counters (tenant_id, counter_type, period, next_value)
  VALUES (core.current_tenant_id(), p_counter_type, p_period, 2)
  ON CONFLICT (tenant_id, counter_type, period)
  DO UPDATE SET next_value = core.order_counters.next_value + 1, updated_at = now()
  RETURNING next_value - 1
$$;

-- Fiscal-year period label for yearly series, e.g. 'FY2026' (tenant time zone, fiscal_year_start_month).
-- The label is the calendar year in which the fiscal year starts.
CREATE OR REPLACE FUNCTION core.fiscal_period(p_at timestamptz DEFAULT now())
  RETURNS text
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT 'FY' || CASE WHEN extract(month FROM local_date) >= s.fiscal_year_start_month
                      THEN extract(year FROM local_date)::int
                      ELSE extract(year FROM local_date)::int - 1 END
    FROM core.tenant_settings s
    JOIN core.tenants t ON t.id = s.tenant_id
   CROSS JOIN LATERAL (SELECT (p_at AT TIME ZONE t.time_zone)::date AS local_date) d
   WHERE s.tenant_id = core.current_tenant_id()
$$;

-- ---------------------------------------------------------------------------------------------------
-- Credit check on submit and on ON_HOLD -> ACCEPTED (D4, D22, D66; design 5.2; DB-3.05).
-- Locks the retailer's balance row first, which serialises concurrent submits for the same retailer:
-- two orders cannot both squeeze under the limit. Open orders: ACCEPTED, PICKING, PACKED, DISPATCHED.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.credit_check(p_retailer_id uuid, p_order_id uuid, p_order_total_minor bigint)
  RETURNS TABLE (credit_limit_minor bigint, balance_minor bigint, open_orders_minor bigint,
                 exposure_minor bigint, within_limit boolean)
  LANGUAGE plpgsql VOLATILE
  SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM core.retailer_balances rb
   WHERE rb.tenant_id = core.current_tenant_id() AND rb.retailer_id = p_retailer_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'retailer % not found', p_retailer_id USING ERRCODE = 'no_data_found';
  END IF;

  RETURN QUERY
  SELECT r.credit_limit_minor,
         rb.balance_minor,
         coalesce(o.open_minor, 0)::bigint,
         (rb.balance_minor + coalesce(o.open_minor, 0) + p_order_total_minor)::bigint,
         r.credit_limit_minor IS NULL
           OR rb.balance_minor + coalesce(o.open_minor, 0) + p_order_total_minor <= r.credit_limit_minor
    FROM core.retailers r
    JOIN core.retailer_balances rb ON rb.tenant_id = r.tenant_id AND rb.retailer_id = r.id
    LEFT JOIN LATERAL (
          SELECT sum(x.total_minor) AS open_minor
            FROM core.orders x
           WHERE x.tenant_id = r.tenant_id AND x.retailer_id = r.id
             AND x.status IN ('ACCEPTED','PICKING','PACKED','DISPATCHED')
             AND x.id <> p_order_id) o ON true
   WHERE r.tenant_id = core.current_tenant_id() AND r.id = p_retailer_id;
END $$;

-- Possible duplicate (D23): same retailer, same content hash, submitted within 10 minutes on any
-- channel, previous order not CANCELLED.
CREATE OR REPLACE FUNCTION core.find_possible_duplicate(p_retailer_id uuid, p_content_hash bytea, p_order_id uuid,
                                                        p_at timestamptz DEFAULT now())
  RETURNS uuid
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT o.id
    FROM core.orders o
   WHERE o.tenant_id = core.current_tenant_id() AND o.retailer_id = p_retailer_id
     AND o.submitted_at IS NOT NULL
     AND o.submitted_at >= p_at - interval '10 minutes'
     AND o.content_hash = p_content_hash
     AND o.status <> 'CANCELLED'
     AND o.id <> p_order_id
   ORDER BY o.submitted_at DESC
   LIMIT 1
$$;

-- ---------------------------------------------------------------------------------------------------
-- Nightly reconciliation (DB-4.04; design 5.1, 5.2). Called by the reconciliation job (BE-4.05) per
-- tenant through TenantJobRunner. Each row returned is a mismatch: the job opens a RECONCILIATION
-- discrepancy and alerts; balances are never auto-corrected.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.stock_reconciliation()
  RETURNS TABLE (warehouse_id uuid, product_id uuid, balance_on_hand bigint, ledger_on_hand bigint,
                 balance_reserved bigint, ledger_reserved bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  WITH ledger AS (
    SELECT m.warehouse_id, m.product_id, sum(m.on_hand_delta)::bigint AS on_hand, sum(m.reserved_delta)::bigint AS reserved
      FROM core.stock_movements m
     WHERE m.tenant_id = core.current_tenant_id()
     GROUP BY m.warehouse_id, m.product_id
  ), bal AS (
    SELECT b.warehouse_id, b.product_id, b.on_hand, b.reserved
      FROM core.stock_balances b
     WHERE b.tenant_id = core.current_tenant_id()
  )
  SELECT coalesce(b.warehouse_id, l.warehouse_id), coalesce(b.product_id, l.product_id),
         b.on_hand, l.on_hand, b.reserved, l.reserved
    FROM bal b
    FULL JOIN ledger l ON l.warehouse_id = b.warehouse_id AND l.product_id = b.product_id
   WHERE coalesce(b.on_hand, 0)  <> coalesce(l.on_hand, 0)
      OR coalesce(b.reserved, 0) <> coalesce(l.reserved, 0)
$$;

-- Second check: reserved stock equals what open orders hold (ACCEPTED/PICKING: ordered; PACKED: picked).
CREATE OR REPLACE FUNCTION core.reservation_reconciliation()
  RETURNS TABLE (warehouse_id uuid, product_id uuid, balance_reserved bigint, orders_reserved bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  WITH held AS (
    SELECT o.warehouse_id, l.product_id,
           sum(CASE WHEN o.status = 'PACKED' THEN coalesce(l.qty_picked_base, 0) ELSE l.qty_ordered_base END)::bigint AS reserved
      FROM core.orders o
      JOIN core.order_lines l ON l.tenant_id = o.tenant_id AND l.order_id = o.id
     WHERE o.tenant_id = core.current_tenant_id() AND o.status IN ('ACCEPTED','PICKING','PACKED')
     GROUP BY o.warehouse_id, l.product_id
  ), bal AS (
    SELECT b.warehouse_id, b.product_id, b.reserved
      FROM core.stock_balances b
     WHERE b.tenant_id = core.current_tenant_id() AND b.reserved <> 0
  )
  SELECT coalesce(b.warehouse_id, h.warehouse_id), coalesce(b.product_id, h.product_id),
         coalesce(b.reserved, 0), coalesce(h.reserved, 0)
    FROM bal b
    FULL JOIN held h ON h.warehouse_id = b.warehouse_id AND h.product_id = b.product_id
   WHERE coalesce(b.reserved, 0) <> coalesce(h.reserved, 0)
$$;

CREATE OR REPLACE FUNCTION core.receivable_reconciliation()
  RETURNS TABLE (retailer_id uuid, balance_minor bigint, ledger_minor bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  WITH ledger AS (
    SELECT e.retailer_id, sum(e.amount_minor)::bigint AS amount
      FROM core.receivable_entries e
     WHERE e.tenant_id = core.current_tenant_id()
     GROUP BY e.retailer_id
  )
  SELECT b.retailer_id, b.balance_minor, coalesce(l.amount, 0)
    FROM core.retailer_balances b
    LEFT JOIN ledger l ON l.retailer_id = b.retailer_id
   WHERE b.tenant_id = core.current_tenant_id()
     AND b.balance_minor <> coalesce(l.amount, 0)
$$;

-- ---------------------------------------------------------------------------------------------------
-- Trip check-in (DB-6.04; D24, D25): per product, what should come back (undelivered quantities of the
-- trip's deliveries) against what was counted. counted_base is NULL until the check-in is recorded;
-- a non-zero variance opens a CHECK_IN_VARIANCE discrepancy.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.trip_checkin_variances(p_trip_id uuid)
  RETURNS TABLE (product_id uuid, expected_back_base bigint, counted_base bigint, variance_base bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT dl.product_id,
         sum(coalesce(dl.qty_undelivered_base, dl.qty_dispatched_base))::bigint,
         CASE WHEN bool_and(dl.qty_returned_base IS NOT NULL) THEN sum(dl.qty_returned_base)::bigint END,
         CASE WHEN bool_and(dl.qty_returned_base IS NOT NULL)
              THEN (sum(dl.qty_returned_base) - sum(coalesce(dl.qty_undelivered_base, dl.qty_dispatched_base)))::bigint END
    FROM core.deliveries d
    JOIN core.delivery_lines dl ON dl.tenant_id = d.tenant_id AND dl.order_id = d.order_id AND dl.delivery_id = d.id
   WHERE d.tenant_id = core.current_tenant_id() AND d.trip_id = p_trip_id
   GROUP BY dl.product_id
  HAVING sum(coalesce(dl.qty_undelivered_base, dl.qty_dispatched_base)) > 0
      OR sum(coalesce(dl.qty_returned_base, 0)) > 0
$$;

-- ---------------------------------------------------------------------------------------------------
-- Retailer statement with running balance (DB-7.03; D33, D38). One opening row, then the entries of
-- [p_from, p_to] by effective date. Keyset-friendly ordering: effective_date, created_at, id.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.retailer_statement(p_retailer_id uuid, p_from date, p_to date)
  RETURNS TABLE (effective_date date, created_at timestamptz, entry_id uuid, entry_type text, document_no text,
                 reason text, amount_minor bigint, running_balance_minor bigint, currency char(3))
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  WITH opening AS (
    SELECT coalesce(sum(e.amount_minor), 0)::bigint AS amount
      FROM core.receivable_entries e
     WHERE e.tenant_id = core.current_tenant_id() AND e.retailer_id = p_retailer_id AND e.effective_date < p_from
  ), cur AS (
    SELECT rb.currency FROM core.retailer_balances rb
     WHERE rb.tenant_id = core.current_tenant_id() AND rb.retailer_id = p_retailer_id
  )
  SELECT p_from, NULL::timestamptz, NULL::uuid, 'OPENING', NULL::text, NULL::text,
         o.amount, o.amount, c.currency
    FROM opening o CROSS JOIN cur c
  UNION ALL
  SELECT e.effective_date, e.created_at, e.id, e.entry_type, e.document_no, e.reason, e.amount_minor,
         (o.amount + sum(e.amount_minor) OVER (ORDER BY e.effective_date, e.created_at, e.id))::bigint,
         e.currency
    FROM core.receivable_entries e CROSS JOIN opening o
   WHERE e.tenant_id = core.current_tenant_id() AND e.retailer_id = p_retailer_id
     AND e.effective_date BETWEEN p_from AND p_to
$$;

-- ---------------------------------------------------------------------------------------------------
-- Owner / manager dashboard (DB-7.02). Business day in the tenant time zone. Indexes and plans are
-- recorded in database/reports/explain-report.md.
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION core.dashboard_orders_by_status(p_from timestamptz, p_to timestamptz)
  RETURNS TABLE (status text, order_count bigint, total_minor bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT s.status, count(o.id), coalesce(sum(o.total_minor), 0)::bigint
    FROM unnest(ARRAY['SUBMITTED','ON_HOLD','ACCEPTED','PICKING','PACKED','DISPATCHED',
                      'DELIVERED','PARTIALLY_DELIVERED','DELIVERY_FAILED','REJECTED','CANCELLED']) AS s(status)
    LEFT JOIN core.orders o
      ON o.tenant_id = core.current_tenant_id() AND o.status = s.status
     AND o.created_at >= p_from AND o.created_at < p_to
   GROUP BY s.status
$$;

CREATE OR REPLACE FUNCTION core.dashboard_receivables_summary()
  RETURNS TABLE (currency char(3), retailers_owing bigint, total_outstanding_minor bigint,
                 retailers_over_limit bigint, pending_payments bigint, pending_payments_minor bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT b.currency,
         count(*) FILTER (WHERE b.balance_minor > 0),
         coalesce(sum(b.balance_minor) FILTER (WHERE b.balance_minor > 0), 0)::bigint,
         count(*) FILTER (WHERE r.credit_limit_minor IS NOT NULL AND b.balance_minor > r.credit_limit_minor),
         (SELECT count(*) FROM core.payments p
           WHERE p.tenant_id = core.current_tenant_id() AND p.status = 'PENDING_VERIFICATION' AND p.currency = b.currency),
         (SELECT coalesce(sum(p.amount_minor), 0)::bigint FROM core.payments p
           WHERE p.tenant_id = core.current_tenant_id() AND p.status = 'PENDING_VERIFICATION' AND p.currency = b.currency)
    FROM core.retailer_balances b
    JOIN core.retailers r ON r.tenant_id = b.tenant_id AND r.id = b.retailer_id
   WHERE b.tenant_id = core.current_tenant_id()
   GROUP BY b.currency
$$;

CREATE OR REPLACE FUNCTION core.dashboard_low_stock(p_warehouse_id uuid, p_threshold_base bigint, p_limit int DEFAULT 50)
  RETURNS TABLE (product_id uuid, sku text, name text, on_hand bigint, reserved bigint, available bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT b.product_id, p.sku, p.name, b.on_hand, b.reserved, b.available
    FROM core.stock_balances b
    JOIN core.products p ON p.tenant_id = b.tenant_id AND p.id = b.product_id
   WHERE b.tenant_id = core.current_tenant_id() AND b.warehouse_id = p_warehouse_id
     AND b.available <= p_threshold_base AND p.status = 'ACTIVE'
   ORDER BY b.available, p.sku
   LIMIT p_limit
$$;

CREATE OR REPLACE FUNCTION core.dashboard_pending_work()
  RETURNS TABLE (item text, pending bigint)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT 'orders_on_hold', count(*) FROM core.orders WHERE tenant_id = core.current_tenant_id() AND status = 'ON_HOLD'
  UNION ALL
  SELECT 'stock_adjustments', count(*) FROM core.stock_adjustment_requests WHERE tenant_id = core.current_tenant_id() AND status = 'PENDING'
  UNION ALL
  SELECT 'receivable_adjustments', count(*) FROM core.receivable_adjustment_requests WHERE tenant_id = core.current_tenant_id() AND status = 'PENDING'
  UNION ALL
  SELECT 'payments_to_verify', count(*) FROM core.payments WHERE tenant_id = core.current_tenant_id() AND status = 'PENDING_VERIFICATION'
  UNION ALL
  SELECT 'returns_to_decide', count(*) FROM core.returns WHERE tenant_id = core.current_tenant_id() AND status = 'REQUESTED'
  UNION ALL
  SELECT 'open_discrepancies', count(*) FROM core.discrepancies WHERE tenant_id = core.current_tenant_id() AND status = 'OPEN'
$$;

-- Stock accuracy (D30, D69): CLOSED counts only; lines whose variance request is still PENDING are excluded.
CREATE OR REPLACE FUNCTION core.stock_accuracy(p_warehouse_id uuid, p_from timestamptz, p_to timestamptz)
  RETURNS TABLE (lines_counted bigint, lines_accurate bigint, accuracy_pct numeric)
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT count(*), count(*) FILTER (WHERE l.counted_qty = l.system_qty),
         round(100.0 * count(*) FILTER (WHERE l.counted_qty = l.system_qty) / nullif(count(*), 0), 2)
    FROM core.stock_counts c
    JOIN core.stock_count_lines l ON l.tenant_id = c.tenant_id AND l.stock_count_id = c.id
   WHERE c.tenant_id = core.current_tenant_id() AND c.warehouse_id = p_warehouse_id AND c.status = 'CLOSED'
     AND c.closed_at >= p_from AND c.closed_at < p_to AND l.counted_qty IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM core.stock_adjustment_requests a
                      WHERE a.tenant_id = l.tenant_id AND a.stock_count_line_id = l.id AND a.status = 'PENDING')
$$;

GRANT EXECUTE ON FUNCTION
  core.next_document_number(text, text), core.fiscal_period(timestamptz),
  core.credit_check(uuid, uuid, bigint), core.find_possible_duplicate(uuid, bytea, uuid, timestamptz),
  core.stock_reconciliation(), core.reservation_reconciliation(), core.receivable_reconciliation(),
  core.trip_checkin_variances(uuid), core.retailer_statement(uuid, date, date),
  core.dashboard_orders_by_status(timestamptz, timestamptz), core.dashboard_receivables_summary(),
  core.dashboard_low_stock(uuid, bigint, int), core.dashboard_pending_work(),
  core.stock_accuracy(uuid, timestamptz, timestamptz)
TO app;
