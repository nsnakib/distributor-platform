-- V15 (Sprint 6; DB-6.01, DB-6.02, DB-6.03, DB-6.04): delivery_lines, returns, return_lines, payments,
-- and the delivery-action log links on idempotency_keys.

CREATE TABLE core.delivery_lines (
  id                   uuid        NOT NULL,
  tenant_id            uuid        NOT NULL,
  order_id             uuid        NOT NULL,
  delivery_id          uuid        NOT NULL,
  order_line_id        uuid        NOT NULL,
  product_id           uuid        NOT NULL,
  qty_dispatched_base  bigint      NOT NULL CONSTRAINT ck_dl_dispatched CHECK (qty_dispatched_base >= 0),
  qty_delivered_base   bigint      CONSTRAINT ck_dl_delivered CHECK (qty_delivered_base >= 0),
  qty_undelivered_base bigint      CONSTRAINT ck_dl_undelivered CHECK (qty_undelivered_base >= 0),
  undelivered_reason   text        CONSTRAINT ck_dl_reason CHECK (undelivered_reason IN ('SHORT','REFUSED','DAMAGED','FAILED_STOP')),
  qty_returned_base    bigint      CONSTRAINT ck_dl_returned_nonneg CHECK (qty_returned_base >= 0),  -- counted at check-in (D24)
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  created_by           uuid,
  updated_by           uuid,
  version              bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_delivery_lines PRIMARY KEY (id),
  CONSTRAINT uq_delivery_lines_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_delivery_lines UNIQUE (tenant_id, delivery_id, order_line_id),
  -- Delivery and order line belong to the same order.
  CONSTRAINT fk_dl_delivery FOREIGN KEY (tenant_id, order_id, delivery_id) REFERENCES core.deliveries (tenant_id, order_id, id),
  CONSTRAINT fk_dl_order_line FOREIGN KEY (tenant_id, order_id, order_line_id) REFERENCES core.order_lines (tenant_id, order_id, id),
  CONSTRAINT fk_dl_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_dl_balance CHECK ((qty_delivered_base IS NULL) = (qty_undelivered_base IS NULL)
                                  AND (qty_delivered_base IS NULL OR qty_delivered_base + qty_undelivered_base = qty_dispatched_base)),
  CONSTRAINT ck_dl_undelivered_reason CHECK (coalesce(qty_undelivered_base, 0) = 0 OR undelivered_reason IS NOT NULL),
  CONSTRAINT ck_dl_returned CHECK (qty_returned_base IS NULL OR qty_returned_base <= qty_undelivered_base)
);
CREATE INDEX ix_dl_tenant_delivery ON core.delivery_lines (tenant_id, order_id, delivery_id);
CREATE INDEX ix_dl_tenant_order_line ON core.delivery_lines (tenant_id, order_id, order_line_id);
CREATE INDEX ix_dl_tenant_product ON core.delivery_lines (tenant_id, product_id);
CALL core.apply_tenant_rls('core.delivery_lines');

-- Customer returns after delivery (D26, D27, D29, D39, D43, D50, D56, D65).
CREATE TABLE core.returns (
  id                 uuid        NOT NULL,
  tenant_id          uuid        NOT NULL,
  return_no          text        NOT NULL,
  retailer_id        uuid        NOT NULL,
  order_id           uuid        NOT NULL,
  warehouse_id       uuid        NOT NULL,
  source             text        NOT NULL CONSTRAINT ck_returns_source CHECK (source IN ('PORTAL','VISIT','COUNTER')),
  trip_id            uuid,
  status             text        NOT NULL DEFAULT 'REQUESTED'
                       CONSTRAINT ck_returns_status CHECK (status IN ('REQUESTED','APPROVED','REJECTED','RECEIVED')),
  reason             text        NOT NULL,
  requested_by       uuid        NOT NULL,
  decided_by         uuid,
  decided_at         timestamptz,
  self_approved      boolean     NOT NULL DEFAULT false,    -- D65: sole-Owner exception, flagged SELF_APPROVED
  rejection_reason   text,
  received_by        uuid,
  received_at        timestamptz,
  credit_note_no     text,
  credit_total_minor bigint      CONSTRAINT ck_returns_credit_total CHECK (credit_total_minor >= 0),
  currency           char(3)     NOT NULL CONSTRAINT ck_returns_currency CHECK (currency ~ '^[A-Z]{3}$'),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid,
  updated_by         uuid,
  version            bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_returns PRIMARY KEY (id),
  CONSTRAINT uq_returns_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_returns_tenant_order_id UNIQUE (tenant_id, order_id, id),
  CONSTRAINT uq_returns_tenant_return_no UNIQUE (tenant_id, return_no),
  CONSTRAINT fk_returns_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_returns_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT fk_returns_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_returns_trip FOREIGN KEY (tenant_id, trip_id) REFERENCES core.delivery_trips (tenant_id, id),
  CONSTRAINT fk_returns_requested_by FOREIGN KEY (tenant_id, requested_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_returns_decided_by FOREIGN KEY (tenant_id, decided_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_returns_received_by FOREIGN KEY (tenant_id, received_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_returns_four_eyes CHECK (decided_by IS NULL OR decided_by <> requested_by OR self_approved),
  CONSTRAINT ck_returns_self CHECK (NOT self_approved OR decided_by = requested_by),
  CONSTRAINT ck_returns_decided CHECK ((status = 'REQUESTED') = (decided_by IS NULL) AND (decided_by IS NULL) = (decided_at IS NULL)),
  CONSTRAINT ck_returns_rejected CHECK ((status = 'REJECTED') = (rejection_reason IS NOT NULL)),
  CONSTRAINT ck_returns_received CHECK ((status = 'RECEIVED') = (received_at IS NOT NULL AND received_by IS NOT NULL
                                                                 AND credit_note_no IS NOT NULL AND credit_total_minor IS NOT NULL)),
  CONSTRAINT ck_returns_visit_trip CHECK (source <> 'VISIT' OR trip_id IS NOT NULL)
);
CREATE UNIQUE INDEX uq_returns_tenant_credit_note_no ON core.returns (tenant_id, credit_note_no) WHERE credit_note_no IS NOT NULL;
CREATE INDEX ix_returns_tenant_status_created ON core.returns (tenant_id, status, created_at);
CREATE INDEX ix_returns_tenant_order ON core.returns (tenant_id, order_id);
CREATE INDEX ix_returns_tenant_retailer_created ON core.returns (tenant_id, retailer_id, created_at DESC);
CREATE INDEX ix_returns_tenant_trip ON core.returns (tenant_id, trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX ix_returns_tenant_warehouse ON core.returns (tenant_id, warehouse_id);
CREATE INDEX ix_returns_tenant_requested_by ON core.returns (tenant_id, requested_by);
CREATE INDEX ix_returns_tenant_decided_by ON core.returns (tenant_id, decided_by) WHERE decided_by IS NOT NULL;
CREATE INDEX ix_returns_tenant_received_by ON core.returns (tenant_id, received_by) WHERE received_by IS NOT NULL;
CALL core.apply_tenant_rls('core.returns');

CREATE TABLE core.return_lines (
  id                uuid        NOT NULL,
  tenant_id         uuid        NOT NULL,
  order_id          uuid        NOT NULL,
  return_id         uuid        NOT NULL,
  order_line_id     uuid        NOT NULL,
  product_id        uuid        NOT NULL,
  qty_base          bigint      NOT NULL CONSTRAINT ck_return_lines_qty CHECK (qty_base > 0),
  condition         text        NOT NULL CONSTRAINT ck_return_lines_condition CHECK (condition IN ('GOOD','DAMAGED')),
  unit_credit_minor bigint      NOT NULL CONSTRAINT ck_return_lines_unit_credit CHECK (unit_credit_minor >= 0),
  line_credit_minor bigint      NOT NULL CONSTRAINT ck_return_lines_line_credit CHECK (line_credit_minor >= 0),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  updated_by        uuid,
  version           bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_return_lines PRIMARY KEY (id),
  CONSTRAINT uq_return_lines_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_return_lines UNIQUE (tenant_id, return_id, order_line_id, condition),
  -- A return line can only refer to a line of the order being returned.
  CONSTRAINT fk_return_lines_return FOREIGN KEY (tenant_id, order_id, return_id) REFERENCES core.returns (tenant_id, order_id, id),
  CONSTRAINT fk_return_lines_order_line FOREIGN KEY (tenant_id, order_id, order_line_id) REFERENCES core.order_lines (tenant_id, order_id, id),
  CONSTRAINT fk_return_lines_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_return_lines_credit CHECK (line_credit_minor = qty_base * unit_credit_minor)
);
CREATE INDEX ix_return_lines_tenant_return ON core.return_lines (tenant_id, order_id, return_id);
CREATE INDEX ix_return_lines_tenant_order_line ON core.return_lines (tenant_id, order_id, order_line_id);
CREATE INDEX ix_return_lines_tenant_product ON core.return_lines (tenant_id, product_id);
CALL core.apply_tenant_rls('core.return_lines');

-- Payments (D32, D33, D59). Methods follow the API contract.
CREATE TABLE core.payments (
  id                          uuid        NOT NULL,
  tenant_id                   uuid        NOT NULL,
  payment_no                  text        NOT NULL,
  retailer_id                 uuid        NOT NULL,
  method                      text        NOT NULL CONSTRAINT ck_payments_method CHECK (method IN ('CASH','CHEQUE','BANK_TRANSFER','MOBILE_WALLET')),
  amount_minor                bigint      NOT NULL CONSTRAINT ck_payments_amount CHECK (amount_minor > 0),
  currency                    char(3)     NOT NULL CONSTRAINT ck_payments_currency CHECK (currency ~ '^[A-Z]{3}$'),
  reference                   text,
  paid_on                     date        NOT NULL,
  source                      text        NOT NULL CONSTRAINT ck_payments_source CHECK (source IN ('ACCOUNTANT','PORTAL','FIELD')),
  status                      text        NOT NULL CONSTRAINT ck_payments_status CHECK (status IN ('PENDING_VERIFICATION','VERIFIED','REJECTED')),
  submitted_by                uuid        NOT NULL,
  collected_by                uuid,
  trip_id                     uuid,
  occurred_at                 timestamptz,
  verified_by                 uuid,
  verified_at                 timestamptz,
  rejection_reason            text,
  receivable_entry_id         uuid,
  receivable_entry_created_at timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  created_by                  uuid,
  updated_by                  uuid,
  version                     bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_payments PRIMARY KEY (id),
  CONSTRAINT uq_payments_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_payments_tenant_payment_no UNIQUE (tenant_id, payment_no),
  CONSTRAINT fk_payments_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_payments_submitted_by FOREIGN KEY (tenant_id, submitted_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_payments_collected_by FOREIGN KEY (tenant_id, collected_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_payments_verified_by FOREIGN KEY (tenant_id, verified_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_payments_trip FOREIGN KEY (tenant_id, trip_id) REFERENCES core.delivery_trips (tenant_id, id),
  -- Accountant-entered payments may be created VERIFIED; portal and field payments need a verifier.
  CONSTRAINT ck_payments_initial CHECK (source = 'ACCOUNTANT' OR status <> 'VERIFIED' OR verified_by IS NOT NULL),
  CONSTRAINT ck_payments_field CHECK (source <> 'FIELD' OR (collected_by IS NOT NULL AND method IN ('CASH','CHEQUE') AND occurred_at IS NOT NULL)),
  CONSTRAINT ck_payments_verifier CHECK (verified_by IS NULL OR verified_by <> coalesce(collected_by, submitted_by)
                                         OR source = 'ACCOUNTANT'),
  CONSTRAINT ck_payments_verified CHECK ((verified_by IS NULL) = (verified_at IS NULL)),
  CONSTRAINT ck_payments_rejected CHECK ((status = 'REJECTED') = (rejection_reason IS NOT NULL)),
  CONSTRAINT ck_payments_posted CHECK ((status = 'VERIFIED') = (receivable_entry_id IS NOT NULL AND receivable_entry_created_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_payments_tenant_method_reference ON core.payments (tenant_id, method, reference)
  WHERE reference IS NOT NULL AND status <> 'REJECTED';                                  -- duplicate reference guard
CREATE INDEX ix_payments_tenant_pending ON core.payments (tenant_id, created_at) WHERE status = 'PENDING_VERIFICATION';
CREATE INDEX ix_payments_tenant_retailer_created ON core.payments (tenant_id, retailer_id, created_at DESC);
CREATE INDEX ix_payments_tenant_collector_pending ON core.payments (tenant_id, collected_by) WHERE status = 'PENDING_VERIFICATION';
CREATE INDEX ix_payments_tenant_collected_by ON core.payments (tenant_id, collected_by) WHERE collected_by IS NOT NULL;
CREATE INDEX ix_payments_tenant_submitted_by ON core.payments (tenant_id, submitted_by);
CREATE INDEX ix_payments_tenant_verified_by ON core.payments (tenant_id, verified_by) WHERE verified_by IS NOT NULL;
CREATE INDEX ix_payments_tenant_trip ON core.payments (tenant_id, trip_id) WHERE trip_id IS NOT NULL;
CALL core.apply_tenant_rls('core.payments');

-- Delivery action log (D59): link offline actions to their trip and delivery.
ALTER TABLE core.idempotency_keys
  ADD CONSTRAINT fk_idempotency_keys_trip FOREIGN KEY (tenant_id, trip_id) REFERENCES core.delivery_trips (tenant_id, id),
  ADD CONSTRAINT fk_idempotency_keys_delivery FOREIGN KEY (tenant_id, delivery_id) REFERENCES core.deliveries (tenant_id, id);
CREATE INDEX ix_idempotency_keys_tenant_trip ON core.idempotency_keys (tenant_id, trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX ix_idempotency_keys_tenant_delivery ON core.idempotency_keys (tenant_id, delivery_id) WHERE delivery_id IS NOT NULL;
