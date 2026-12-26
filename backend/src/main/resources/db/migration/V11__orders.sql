-- V11 (Sprint 3; DB-3.01, DB-3.02, DB-3.03, DB-3.06): orders, order_lines, order_status_history,
-- order_counters, idempotency_keys and their indexes. The tables are new and empty, so the indexes are
-- created here; later index changes on these (large) tables use CREATE INDEX CONCURRENTLY (design 7.3).

CREATE TABLE core.orders (
  id                      uuid        NOT NULL,
  tenant_id               uuid        NOT NULL,
  order_no                text,       -- allocated at submit; DRAFTs have none (design 6.1)
  retailer_id             uuid        NOT NULL,
  warehouse_id            uuid        NOT NULL,
  route_id                uuid        NOT NULL,
  price_list_id           uuid        NOT NULL,
  source                  text        NOT NULL CONSTRAINT ck_orders_source CHECK (source IN ('STAFF','PORTAL')),
  placed_by               uuid        NOT NULL,
  status                  text        NOT NULL DEFAULT 'DRAFT' CONSTRAINT ck_orders_status CHECK (status IN
                            ('DRAFT','SUBMITTED','ON_HOLD','ACCEPTED','REJECTED','PICKING','PACKED','DISPATCHED',
                             'DELIVERED','PARTIALLY_DELIVERED','DELIVERY_FAILED','CANCELLED')),
  hold_reasons            text[]      NOT NULL DEFAULT '{}',
  hold_decided_by         uuid,
  status_reason           text,
  currency                char(3)     NOT NULL CONSTRAINT ck_orders_currency CHECK (currency ~ '^[A-Z]{3}$'),
  prices_include_tax      boolean     NOT NULL,
  subtotal_minor          bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_orders_subtotal CHECK (subtotal_minor >= 0),
  discount_minor          bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_orders_discount CHECK (discount_minor >= 0),
  tax_minor               bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_orders_tax CHECK (tax_minor >= 0),
  total_minor             bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_orders_total_nonneg CHECK (total_minor >= 0),
  content_hash            bytea       CONSTRAINT ck_orders_content_hash CHECK (octet_length(content_hash) = 32),
  requested_delivery_date date,
  notes                   text,
  submitted_at            timestamptz,
  accepted_at             timestamptz,
  dispatched_at           timestamptz,
  closed_at               timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  created_by              uuid,
  updated_by              uuid,
  version                 bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_orders PRIMARY KEY (id),
  CONSTRAINT uq_orders_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_orders_tenant_order_no UNIQUE (tenant_id, order_no),
  CONSTRAINT fk_orders_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_orders_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_orders_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_orders_route FOREIGN KEY (tenant_id, route_id) REFERENCES core.routes (tenant_id, id),
  CONSTRAINT fk_orders_price_list FOREIGN KEY (tenant_id, price_list_id) REFERENCES core.price_lists (tenant_id, id),
  CONSTRAINT fk_orders_placed_by FOREIGN KEY (tenant_id, placed_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_orders_hold_decided_by FOREIGN KEY (tenant_id, hold_decided_by) REFERENCES core.users (tenant_id, id),
  -- D40/D57: hold reasons from the canonical set; non-empty exactly when ON_HOLD.
  CONSTRAINT ck_orders_hold_reasons CHECK (hold_reasons <@ ARRAY['CREDIT_LIMIT','DISCOUNT_CAP','POSSIBLE_DUPLICATE']::text[]
                                           AND (status = 'ON_HOLD') = (cardinality(hold_reasons) > 0)),
  CONSTRAINT ck_orders_total CHECK (total_minor = subtotal_minor - discount_minor
                                    + CASE WHEN prices_include_tax THEN 0 ELSE tax_minor END),
  -- The number is allocated at submit, so it exists exactly when the order was submitted
  -- (a draft cancelled before submit keeps no number, D8).
  CONSTRAINT ck_orders_number CHECK ((order_no IS NULL) = (submitted_at IS NULL)),
  CONSTRAINT ck_orders_submitted CHECK (CASE status WHEN 'DRAFT' THEN submitted_at IS NULL
                                                    WHEN 'CANCELLED' THEN true
                                                    ELSE submitted_at IS NOT NULL END),
  CONSTRAINT ck_orders_reason CHECK (status NOT IN ('REJECTED','DELIVERY_FAILED') OR status_reason IS NOT NULL)
);
CREATE INDEX ix_orders_tenant_status_created ON core.orders (tenant_id, status, created_at DESC);
CREATE INDEX ix_orders_tenant_retailer_created ON core.orders (tenant_id, retailer_id, created_at DESC);
CREATE INDEX ix_orders_tenant_warehouse_open ON core.orders (tenant_id, warehouse_id, status)
  WHERE status IN ('ACCEPTED','PICKING','PACKED');
CREATE INDEX ix_orders_tenant_warehouse ON core.orders (tenant_id, warehouse_id);
CREATE INDEX ix_orders_tenant_retailer_open_credit ON core.orders (tenant_id, retailer_id) INCLUDE (total_minor)
  WHERE status IN ('ACCEPTED','PICKING','PACKED','DISPATCHED');                       -- credit check (D22)
CREATE INDEX ix_orders_tenant_retailer_submitted ON core.orders (tenant_id, retailer_id, submitted_at DESC)
  INCLUDE (content_hash, status) WHERE submitted_at IS NOT NULL;                      -- duplicate check (D23)
CREATE INDEX ix_orders_tenant_route ON core.orders (tenant_id, route_id);
CREATE INDEX ix_orders_tenant_price_list ON core.orders (tenant_id, price_list_id);
CREATE INDEX ix_orders_tenant_placed_by ON core.orders (tenant_id, placed_by, created_at DESC);
CREATE INDEX ix_orders_tenant_hold_decided_by ON core.orders (tenant_id, hold_decided_by) WHERE hold_decided_by IS NOT NULL;
ALTER TABLE core.orders SET (autovacuum_vacuum_scale_factor = 0.05);
CALL core.apply_tenant_rls('core.orders');

CREATE TABLE core.order_lines (
  id                    uuid        NOT NULL,
  tenant_id             uuid        NOT NULL,
  order_id              uuid        NOT NULL,
  line_no               integer     NOT NULL CONSTRAINT ck_order_lines_line_no CHECK (line_no > 0),
  product_id            uuid        NOT NULL,
  unit_id               uuid        NOT NULL,
  sku_snapshot          text        NOT NULL,
  product_name_snapshot text        NOT NULL,
  unit_factor           bigint      NOT NULL CONSTRAINT ck_order_lines_unit_factor CHECK (unit_factor > 0),
  qty_ordered           bigint      NOT NULL CONSTRAINT ck_order_lines_qty CHECK (qty_ordered > 0),
  qty_ordered_base      bigint      GENERATED ALWAYS AS (qty_ordered * unit_factor) STORED,
  qty_picked_base       bigint,
  qty_delivered_base    bigint,
  is_free               boolean     NOT NULL DEFAULT false,
  parent_line_id        uuid,
  unit_price_minor      bigint      NOT NULL CONSTRAINT ck_order_lines_price CHECK (unit_price_minor >= 0),
  discount_rule_id      uuid,
  rule_discount_minor   bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_order_lines_rule_discount CHECK (rule_discount_minor >= 0),
  manual_discount_bp    integer     NOT NULL DEFAULT 0 CONSTRAINT ck_order_lines_manual_bp CHECK (manual_discount_bp BETWEEN 0 AND 10000),
  manual_discount_minor bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_order_lines_manual_discount CHECK (manual_discount_minor >= 0),
  tax_category          text        NOT NULL,
  tax_rate_bp           integer     NOT NULL CONSTRAINT ck_order_lines_tax_rate CHECK (tax_rate_bp BETWEEN 0 AND 10000),
  tax_minor             bigint      NOT NULL CONSTRAINT ck_order_lines_tax CHECK (tax_minor >= 0),
  line_total_minor      bigint      NOT NULL CONSTRAINT ck_order_lines_total CHECK (line_total_minor >= 0),
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid,
  updated_by            uuid,
  version               bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_order_lines PRIMARY KEY (id),
  CONSTRAINT uq_order_lines_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_order_lines_tenant_order_id UNIQUE (tenant_id, order_id, id),
  CONSTRAINT uq_order_lines_order_line_no UNIQUE (tenant_id, order_id, line_no),
  CONSTRAINT fk_order_lines_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT fk_order_lines_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT fk_order_lines_unit FOREIGN KEY (tenant_id, product_id, unit_id) REFERENCES core.product_units (tenant_id, product_id, id),
  CONSTRAINT fk_order_lines_discount_rule FOREIGN KEY (tenant_id, discount_rule_id) REFERENCES core.discount_rules (tenant_id, id),
  -- A free line belongs to a paid line of the SAME order (D58).
  CONSTRAINT fk_order_lines_parent FOREIGN KEY (tenant_id, order_id, parent_line_id) REFERENCES core.order_lines (tenant_id, order_id, id),
  CONSTRAINT ck_order_lines_free CHECK (NOT is_free OR (unit_price_minor = 0 AND line_total_minor = 0 AND parent_line_id IS NOT NULL)),
  CONSTRAINT ck_order_lines_paid_no_parent CHECK (is_free OR parent_line_id IS NULL),
  CONSTRAINT ck_order_lines_picked CHECK (qty_picked_base IS NULL OR qty_picked_base BETWEEN 0 AND qty_ordered_base),
  CONSTRAINT ck_order_lines_delivered CHECK (qty_delivered_base IS NULL
                                             OR (qty_picked_base IS NOT NULL AND qty_delivered_base BETWEEN 0 AND qty_picked_base))
);
CREATE INDEX ix_order_lines_tenant_order ON core.order_lines (tenant_id, order_id);
CREATE INDEX ix_order_lines_tenant_product ON core.order_lines (tenant_id, product_id, unit_id);
CREATE INDEX ix_order_lines_tenant_discount_rule ON core.order_lines (tenant_id, discount_rule_id) WHERE discount_rule_id IS NOT NULL;
CREATE INDEX ix_order_lines_tenant_parent ON core.order_lines (tenant_id, order_id, parent_line_id) WHERE parent_line_id IS NOT NULL;
ALTER TABLE core.order_lines SET (autovacuum_vacuum_scale_factor = 0.05);
CALL core.apply_tenant_rls('core.order_lines');

-- Append-only transition history.
CREATE TABLE core.order_status_history (
  id           uuid        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  tenant_id    uuid        NOT NULL,
  order_id     uuid        NOT NULL,
  from_status  text,
  to_status    text        NOT NULL CONSTRAINT ck_osh_to_status CHECK (to_status IN
                 ('DRAFT','SUBMITTED','ON_HOLD','ACCEPTED','REJECTED','PICKING','PACKED','DISPATCHED',
                  'DELIVERED','PARTIALLY_DELIVERED','DELIVERY_FAILED','CANCELLED')),
  actor_type   text        NOT NULL CONSTRAINT ck_osh_actor_type CHECK (actor_type IN ('USER','SYSTEM')),
  actor_id     uuid,
  actor_label  text,
  reason       text,
  hold_reasons text[]      NOT NULL DEFAULT '{}',
  request_id   text,
  CONSTRAINT pk_order_status_history PRIMARY KEY (id, created_at),
  CONSTRAINT fk_osh_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT ck_osh_actor CHECK ((actor_type = 'SYSTEM' AND coalesce(actor_label LIKE 'system:%', false)) OR (actor_type = 'USER' AND actor_id IS NOT NULL)),
  CONSTRAINT ck_osh_changed CHECK (from_status IS DISTINCT FROM to_status)
);
CREATE INDEX ix_order_status_history_tenant_order_created ON core.order_status_history (tenant_id, order_id, created_at);
ALTER TABLE core.order_status_history SET (autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.order_status_history');
CALL core.make_append_only('core.order_status_history');

-- Gap-free document numbers and daily SMS usage (design 6.1, 6.4).
CREATE TABLE core.order_counters (
  tenant_id    uuid        NOT NULL,
  counter_type text        NOT NULL CONSTRAINT ck_order_counters_type CHECK (counter_type IN
                 ('ORDER','DELIVERY_INVOICE','CREDIT_NOTE','RETURN','TRIP','PAYMENT','STOCK_COUNT','SMS_OTP','SMS_DISPATCH')),
  period       text        NOT NULL DEFAULT '',
  next_value   bigint      NOT NULL DEFAULT 1 CONSTRAINT ck_order_counters_next CHECK (next_value > 0),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_order_counters PRIMARY KEY (tenant_id, counter_type, period),
  CONSTRAINT fk_order_counters_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT ck_order_counters_period CHECK (period = '' OR period ~ '^FY[0-9]{4}$' OR period ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  CONSTRAINT ck_order_counters_sms_daily CHECK ((counter_type IN ('SMS_OTP','SMS_DISPATCH')) = (period ~ '^[0-9]{4}-'))
) WITH (fillfactor = 70);
ALTER TABLE core.order_counters SET (autovacuum_vacuum_scale_factor = 0.01, autovacuum_vacuum_cost_limit = 2000);
CALL core.apply_tenant_rls('core.order_counters');

-- Exactly-once API requests and offline delivery actions (D9, D59, D64). FKs to trips and
-- deliveries are added in V16, when those tables exist.
CREATE TABLE core.idempotency_keys (
  id              uuid        NOT NULL,
  tenant_id       uuid        NOT NULL,
  idem_key        text        NOT NULL CONSTRAINT ck_idempotency_keys_key CHECK (char_length(idem_key) BETWEEN 1 AND 100),
  user_id         uuid        NOT NULL,
  scope           text        NOT NULL DEFAULT 'API' CONSTRAINT ck_idempotency_keys_scope CHECK (scope IN ('API','DELIVERY_ACTION')),
  action_type     text        CONSTRAINT ck_idempotency_keys_action CHECK (action_type IN ('CONFIRM','FAIL','RETURN','COLLECT')),
  delivery_id     uuid,
  trip_id         uuid,
  occurred_at     timestamptz,
  received_at     timestamptz,
  request_method  text        NOT NULL,
  request_path    text        NOT NULL,
  request_hash    bytea       NOT NULL CONSTRAINT ck_idempotency_keys_hash CHECK (octet_length(request_hash) = 32),
  status          text        NOT NULL DEFAULT 'IN_PROGRESS' CONSTRAINT ck_idempotency_keys_status CHECK (status IN ('IN_PROGRESS','COMPLETED')),
  response_status smallint,
  response_body   jsonb       CONSTRAINT ck_idempotency_keys_body_size CHECK (pg_column_size(response_body) <= 65536),
  resource_type   text,
  resource_id     uuid,
  expires_at      timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_idempotency_keys PRIMARY KEY (id),
  CONSTRAINT uq_idempotency_keys_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_idempotency_keys_tenant_key UNIQUE (tenant_id, idem_key),
  CONSTRAINT fk_idempotency_keys_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_idempotency_keys_delivery_action CHECK ((scope = 'DELIVERY_ACTION')
                                                        = (action_type IS NOT NULL AND trip_id IS NOT NULL AND occurred_at IS NOT NULL)),
  CONSTRAINT ck_idempotency_keys_completed CHECK ((status = 'COMPLETED') = (response_status IS NOT NULL))
);
CREATE INDEX ix_idempotency_keys_tenant_expires ON core.idempotency_keys (tenant_id, expires_at);
CREATE INDEX ix_idempotency_keys_tenant_user ON core.idempotency_keys (tenant_id, user_id);
CREATE INDEX ix_idempotency_keys_tenant_trip_occurred ON core.idempotency_keys (tenant_id, trip_id, occurred_at) WHERE scope = 'DELIVERY_ACTION';
ALTER TABLE core.idempotency_keys SET (autovacuum_vacuum_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.idempotency_keys');

GRANT MAINTAIN ON core.order_status_history TO maintenance;
