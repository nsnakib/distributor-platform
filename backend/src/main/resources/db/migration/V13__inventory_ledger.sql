-- V13 (Sprint 4; DB-4.01, DB-4.02, DB-4.03, DB-4.05): stock ledger, balances, cycle counts,
-- adjustment requests; discrepancies (pulled forward from DB-7.01: reconciliation (BE-4.05) and
-- short picks (D68) create them from Sprint 4).

CREATE TABLE core.discrepancies (
  id               uuid        NOT NULL,
  tenant_id        uuid        NOT NULL,
  discrepancy_type text        NOT NULL CONSTRAINT ck_discrepancies_type CHECK (discrepancy_type IN
                     ('SHORT_PICK','CHECK_IN_VARIANCE','REJECTED_RETURN','ADJUSTMENT','RECONCILIATION')),  -- API values
  ref_type         text,
  ref_id           uuid,
  warehouse_id     uuid,
  product_id       uuid,
  qty_base         bigint,
  reason           text        NOT NULL,
  status           text        NOT NULL DEFAULT 'OPEN' CONSTRAINT ck_discrepancies_status CHECK (status IN ('OPEN','RESOLVED')),
  resolved_by      uuid,
  resolved_at      timestamptz,
  resolution_note  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid,
  updated_by       uuid,
  version          bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_discrepancies PRIMARY KEY (id),
  CONSTRAINT uq_discrepancies_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_discrepancies_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_discrepancies_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_discrepancies_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT fk_discrepancies_resolved_by FOREIGN KEY (tenant_id, resolved_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_discrepancies_resolved CHECK ((status = 'RESOLVED') = (resolved_by IS NOT NULL AND resolved_at IS NOT NULL AND resolution_note IS NOT NULL)),
  CONSTRAINT ck_discrepancies_ref CHECK ((ref_type IS NULL) = (ref_id IS NULL))
);
CREATE INDEX ix_discrepancies_tenant_status_created ON core.discrepancies (tenant_id, status, created_at);
CREATE INDEX ix_discrepancies_tenant_ref ON core.discrepancies (tenant_id, ref_type, ref_id);
CREATE INDEX ix_discrepancies_tenant_warehouse ON core.discrepancies (tenant_id, warehouse_id) WHERE warehouse_id IS NOT NULL;
CREATE INDEX ix_discrepancies_tenant_product ON core.discrepancies (tenant_id, product_id) WHERE product_id IS NOT NULL;
CREATE INDEX ix_discrepancies_tenant_resolved_by ON core.discrepancies (tenant_id, resolved_by) WHERE resolved_by IS NOT NULL;
CALL core.apply_tenant_rls('core.discrepancies');

-- Stock ledger (design 5.1): explicit deltas make each type's effect a constraint and reconciliation a SUM.
CREATE TABLE core.stock_movements (
  id             uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  tenant_id      uuid        NOT NULL,
  warehouse_id   uuid        NOT NULL,
  product_id     uuid        NOT NULL,
  movement_type  text        NOT NULL,
  qty_base       bigint      NOT NULL CONSTRAINT ck_sm_qty CHECK (qty_base > 0),
  on_hand_delta  bigint      NOT NULL,
  reserved_delta bigint      NOT NULL,
  ref_type       text        CONSTRAINT ck_sm_ref_type CHECK (ref_type IN
                   ('ORDER','PICK_TASK','DELIVERY','TRIP','RETURN','ADJUSTMENT_REQUEST','IMPORT_JOB','RECEIPT')),
  ref_id         uuid,
  reason         text,
  actor_type     text        NOT NULL CONSTRAINT ck_sm_actor_type CHECK (actor_type IN ('USER','SYSTEM')),
  actor_id       uuid,
  actor_label    text,
  approved_by    uuid,
  occurred_at    timestamptz,
  CONSTRAINT pk_stock_movements PRIMARY KEY (id, created_at),
  CONSTRAINT fk_sm_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_sm_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_sm_type_effect CHECK (
    (movement_type, on_hand_delta, reserved_delta) IN (
      ('OPENING_BALANCE',  qty_base, 0),         ('RECEIPT',          qty_base, 0),
      ('RESERVE',          0,  qty_base),        ('RELEASE',          0, -qty_base),
      ('DISPATCH',        -qty_base, -qty_base), ('DELIVERY_RETURN',  qty_base, 0),
      ('CUSTOMER_RETURN',  qty_base, 0),         ('ADJUSTMENT_IN',    qty_base, 0),
      ('ADJUSTMENT_OUT',  -qty_base, 0))),
  CONSTRAINT ck_sm_adjustment CHECK (movement_type NOT IN ('ADJUSTMENT_IN','ADJUSTMENT_OUT')
                                     OR (reason IS NOT NULL AND approved_by IS NOT NULL)),
  CONSTRAINT ck_sm_ref CHECK ((ref_type IS NULL) = (ref_id IS NULL)),
  CONSTRAINT ck_sm_actor CHECK ((actor_type = 'SYSTEM' AND coalesce(actor_label LIKE 'system:%', false)) OR (actor_type = 'USER' AND actor_id IS NOT NULL))
);
-- DB-4.05: stock card / reconciliation index (also covers the product FK); warehouse FK index.
CREATE INDEX ix_stock_movements_tenant_product_wh_created ON core.stock_movements (tenant_id, product_id, warehouse_id, created_at);
CREATE INDEX ix_stock_movements_tenant_wh_created ON core.stock_movements (tenant_id, warehouse_id, created_at);
CREATE INDEX ix_stock_movements_tenant_ref ON core.stock_movements (tenant_id, ref_type, ref_id);
ALTER TABLE core.stock_movements SET (autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.stock_movements');
CALL core.make_append_only('core.stock_movements');
GRANT MAINTAIN ON core.stock_movements TO maintenance;

CREATE TABLE core.stock_balances (
  tenant_id        uuid        NOT NULL,
  warehouse_id     uuid        NOT NULL,
  product_id       uuid        NOT NULL,
  on_hand          bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_sb_on_hand CHECK (on_hand >= 0),
  reserved         bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_sb_reserved CHECK (reserved >= 0 AND reserved <= on_hand),
  available        bigint      GENERATED ALWAYS AS (on_hand - reserved) STORED,
  last_movement_at timestamptz,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  version          bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_stock_balances PRIMARY KEY (tenant_id, warehouse_id, product_id),
  CONSTRAINT fk_sb_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_sb_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id)
) WITH (fillfactor = 80);
CREATE INDEX ix_stock_balances_tenant_product ON core.stock_balances (tenant_id, product_id);
ALTER TABLE core.stock_balances SET (autovacuum_vacuum_scale_factor = 0.01, autovacuum_vacuum_cost_limit = 2000);
REVOKE DELETE, TRUNCATE ON core.stock_balances FROM app;
CALL core.apply_tenant_rls('core.stock_balances');

-- Cycle counts (D30, D60, D69).
CREATE TABLE core.stock_counts (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  count_no     text        NOT NULL,
  warehouse_id uuid        NOT NULL,
  status       text        NOT NULL DEFAULT 'DRAFT' CONSTRAINT ck_stock_counts_status CHECK (status IN ('DRAFT','SUBMITTED','CLOSED')),
  counted_by   uuid        NOT NULL,
  submitted_at timestamptz,
  closed_at    timestamptz,
  note         text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_by   uuid,
  version      bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_stock_counts PRIMARY KEY (id),
  CONSTRAINT uq_stock_counts_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_stock_counts_tenant_count_no UNIQUE (tenant_id, count_no),
  CONSTRAINT fk_stock_counts_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_stock_counts_counted_by FOREIGN KEY (tenant_id, counted_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_stock_counts_dates CHECK ((status = 'DRAFT') = (submitted_at IS NULL) AND (status = 'CLOSED') = (closed_at IS NOT NULL))
);
CREATE INDEX ix_stock_counts_tenant_wh_status_created ON core.stock_counts (tenant_id, warehouse_id, status, created_at DESC);
CREATE INDEX ix_stock_counts_tenant_counted_by ON core.stock_counts (tenant_id, counted_by);
CALL core.apply_tenant_rls('core.stock_counts');

CREATE TABLE core.stock_count_lines (
  id             uuid        NOT NULL,
  tenant_id      uuid        NOT NULL,
  stock_count_id uuid        NOT NULL,
  product_id     uuid        NOT NULL,
  system_qty     bigint      NOT NULL CONSTRAINT ck_scl_system_qty CHECK (system_qty >= 0),
  counted_qty    bigint      CONSTRAINT ck_scl_counted_qty CHECK (counted_qty >= 0),
  variance_qty   bigint      GENERATED ALWAYS AS (counted_qty - system_qty) STORED,
  counted_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid,
  updated_by     uuid,
  version        bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_stock_count_lines PRIMARY KEY (id),
  CONSTRAINT uq_stock_count_lines_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_stock_count_lines UNIQUE (tenant_id, stock_count_id, product_id),
  CONSTRAINT fk_scl_stock_count FOREIGN KEY (tenant_id, stock_count_id) REFERENCES core.stock_counts (tenant_id, id),
  CONSTRAINT fk_scl_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_scl_counted CHECK ((counted_qty IS NULL) = (counted_at IS NULL))
);
CREATE INDEX ix_stock_count_lines_tenant_product ON core.stock_count_lines (tenant_id, product_id);
CALL core.apply_tenant_rls('core.stock_count_lines');

-- Maker-checker for manual stock changes (D30, D45). Reasons follow the API contract.
CREATE TABLE core.stock_adjustment_requests (
  id                  uuid        NOT NULL,
  tenant_id           uuid        NOT NULL,
  warehouse_id        uuid        NOT NULL,
  product_id          uuid        NOT NULL,
  direction           text        NOT NULL CONSTRAINT ck_sar_direction CHECK (direction IN ('IN','OUT')),
  qty_base            bigint      NOT NULL CONSTRAINT ck_sar_qty CHECK (qty_base > 0),
  reason              text        NOT NULL CONSTRAINT ck_sar_reason CHECK (reason IN
                        ('CYCLE_COUNT','DAMAGED','EXPIRED','LOST','FOUND','OTHER')),
  reason_text         text,
  system_qty          bigint,
  counted_qty         bigint      CONSTRAINT ck_sar_counted CHECK (counted_qty >= 0),
  discrepancy_id      uuid,
  stock_count_line_id uuid,
  status              text        NOT NULL DEFAULT 'PENDING' CONSTRAINT ck_sar_status CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  self_approved       boolean     NOT NULL DEFAULT false,
  requested_by        uuid        NOT NULL,
  approved_by         uuid,
  decided_at          timestamptz,
  movement_id         uuid,
  movement_created_at timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_by          uuid,
  version             bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_stock_adjustment_requests PRIMARY KEY (id),
  CONSTRAINT uq_stock_adjustment_requests_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_sar_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_sar_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT fk_sar_discrepancy FOREIGN KEY (tenant_id, discrepancy_id) REFERENCES core.discrepancies (tenant_id, id),
  CONSTRAINT fk_sar_stock_count_line FOREIGN KEY (tenant_id, stock_count_line_id) REFERENCES core.stock_count_lines (tenant_id, id),
  CONSTRAINT fk_sar_requested_by FOREIGN KEY (tenant_id, requested_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_sar_approved_by FOREIGN KEY (tenant_id, approved_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_sar_four_eyes CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  CONSTRAINT ck_sar_self CHECK (NOT self_approved OR approved_by = requested_by),
  CONSTRAINT ck_sar_decided CHECK ((status IN ('APPROVED','REJECTED')) = (approved_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT ck_sar_movement CHECK ((status = 'APPROVED') = (movement_id IS NOT NULL AND movement_created_at IS NOT NULL)),
  CONSTRAINT ck_sar_cycle_count CHECK ((reason = 'CYCLE_COUNT') = (stock_count_line_id IS NOT NULL)
    AND (reason <> 'CYCLE_COUNT' OR (system_qty IS NOT NULL AND counted_qty IS NOT NULL AND counted_qty <> system_qty
         AND qty_base = abs(counted_qty - system_qty)
         AND direction = CASE WHEN counted_qty > system_qty THEN 'IN' ELSE 'OUT' END))),
  CONSTRAINT ck_sar_reason_text CHECK (reason = 'CYCLE_COUNT' OR reason_text IS NOT NULL)
);
CREATE INDEX ix_sar_tenant_status_created ON core.stock_adjustment_requests (tenant_id, status, created_at);
CREATE INDEX ix_sar_tenant_wh_reason_created ON core.stock_adjustment_requests (tenant_id, warehouse_id, reason, created_at);
CREATE INDEX ix_sar_tenant_product ON core.stock_adjustment_requests (tenant_id, product_id);
CREATE INDEX ix_sar_tenant_discrepancy ON core.stock_adjustment_requests (tenant_id, discrepancy_id) WHERE discrepancy_id IS NOT NULL;
CREATE UNIQUE INDEX uq_sar_tenant_count_line ON core.stock_adjustment_requests (tenant_id, stock_count_line_id) WHERE stock_count_line_id IS NOT NULL;
CREATE INDEX ix_sar_tenant_requested_by ON core.stock_adjustment_requests (tenant_id, requested_by);
CREATE INDEX ix_sar_tenant_approved_by ON core.stock_adjustment_requests (tenant_id, approved_by) WHERE approved_by IS NOT NULL;
CALL core.apply_tenant_rls('core.stock_adjustment_requests');
