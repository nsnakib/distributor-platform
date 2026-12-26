-- V14 (Sprint 5; DB-5.01, DB-5.02, DB-5.03): pick_tasks, pick_task_lines, delivery_trips, deliveries.

CREATE TABLE core.pick_tasks (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  order_id     uuid        NOT NULL,
  warehouse_id uuid        NOT NULL,
  assignee_id  uuid,
  status       text        NOT NULL DEFAULT 'PENDING'
                 CONSTRAINT ck_pick_tasks_status CHECK (status IN ('PENDING','IN_PROGRESS','COMPLETED','CANCELLED')),
  started_at   timestamptz,
  completed_at timestamptz,
  put_away_at  timestamptz,           -- goods put back after a cancellation (D8)
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_by   uuid,
  version      bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_pick_tasks PRIMARY KEY (id),
  CONSTRAINT uq_pick_tasks_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_pick_tasks_tenant_order_id UNIQUE (tenant_id, order_id, id),
  CONSTRAINT fk_pick_tasks_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT fk_pick_tasks_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_pick_tasks_assignee FOREIGN KEY (tenant_id, assignee_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_pick_tasks_started CHECK (status = 'PENDING' OR status = 'CANCELLED' OR started_at IS NOT NULL),
  CONSTRAINT ck_pick_tasks_completed CHECK ((status = 'COMPLETED') = (completed_at IS NOT NULL)),
  CONSTRAINT ck_pick_tasks_put_away CHECK (put_away_at IS NULL OR status = 'CANCELLED')
);
CREATE UNIQUE INDEX uq_pick_tasks_one_active ON core.pick_tasks (tenant_id, order_id) WHERE status IN ('PENDING','IN_PROGRESS');
CREATE INDEX ix_pick_tasks_tenant_order ON core.pick_tasks (tenant_id, order_id);
CREATE INDEX ix_pick_tasks_tenant_assignee_status ON core.pick_tasks (tenant_id, assignee_id, status);   -- DB-5.03 work queue
CREATE INDEX ix_pick_tasks_tenant_wh_status ON core.pick_tasks (tenant_id, warehouse_id, status);
CALL core.apply_tenant_rls('core.pick_tasks');

CREATE TABLE core.pick_task_lines (
  id               uuid        NOT NULL,
  tenant_id        uuid        NOT NULL,
  pick_task_id     uuid        NOT NULL,
  order_id         uuid        NOT NULL,
  order_line_id    uuid        NOT NULL,
  product_id       uuid        NOT NULL,
  qty_to_pick_base bigint      NOT NULL CONSTRAINT ck_ptl_qty_to_pick CHECK (qty_to_pick_base > 0),
  qty_picked_base  bigint,
  short_reason     text        CONSTRAINT ck_ptl_short_reason_value CHECK (short_reason IN ('OUT_OF_STOCK','DAMAGED','NOT_FOUND','OTHER')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid,
  updated_by       uuid,
  version          bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_pick_task_lines PRIMARY KEY (id),
  CONSTRAINT uq_pick_task_lines_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_pick_task_lines UNIQUE (tenant_id, pick_task_id, order_line_id),
  -- Task and line belong to the same order (database rule).
  CONSTRAINT fk_ptl_pick_task FOREIGN KEY (tenant_id, order_id, pick_task_id) REFERENCES core.pick_tasks (tenant_id, order_id, id),
  CONSTRAINT fk_ptl_order_line FOREIGN KEY (tenant_id, order_id, order_line_id) REFERENCES core.order_lines (tenant_id, order_id, id),
  CONSTRAINT fk_ptl_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_ptl_picked CHECK (qty_picked_base IS NULL OR qty_picked_base BETWEEN 0 AND qty_to_pick_base),
  CONSTRAINT ck_ptl_short_reason CHECK (qty_picked_base IS NULL OR qty_picked_base = qty_to_pick_base OR short_reason IS NOT NULL)
);
CREATE INDEX ix_ptl_tenant_task ON core.pick_task_lines (tenant_id, order_id, pick_task_id);
CREATE INDEX ix_ptl_tenant_order_line ON core.pick_task_lines (tenant_id, order_id, order_line_id);
CREATE INDEX ix_ptl_tenant_product ON core.pick_task_lines (tenant_id, product_id);
CALL core.apply_tenant_rls('core.pick_task_lines');

-- Dispatch unit: one route, one driver, one day (D5).
CREATE TABLE core.delivery_trips (
  id            uuid        NOT NULL,
  tenant_id     uuid        NOT NULL,
  trip_no       text        NOT NULL,
  route_id      uuid        NOT NULL,
  warehouse_id  uuid        NOT NULL,
  driver_id     uuid        NOT NULL,
  vehicle_note  text,
  trip_date     date        NOT NULL,
  status        text        NOT NULL DEFAULT 'PLANNED'
                  CONSTRAINT ck_delivery_trips_status CHECK (status IN ('PLANNED','DISPATCHED','RETURNED','CLOSED','CANCELLED')),
  dispatched_at timestamptz,
  dispatched_by uuid,
  returned_at   timestamptz,
  returned_by   uuid,
  closed_at     timestamptz,
  closed_by     uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  version       bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_delivery_trips PRIMARY KEY (id),
  CONSTRAINT uq_delivery_trips_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_delivery_trips_tenant_trip_no UNIQUE (tenant_id, trip_no),
  CONSTRAINT fk_delivery_trips_route FOREIGN KEY (tenant_id, route_id) REFERENCES core.routes (tenant_id, id),
  CONSTRAINT fk_delivery_trips_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_delivery_trips_driver FOREIGN KEY (tenant_id, driver_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_delivery_trips_dispatched CHECK (status IN ('PLANNED','CANCELLED') OR (dispatched_at IS NOT NULL AND dispatched_by IS NOT NULL)),
  CONSTRAINT ck_delivery_trips_returned CHECK (status NOT IN ('RETURNED','CLOSED') OR (returned_at IS NOT NULL AND returned_by IS NOT NULL)),
  CONSTRAINT ck_delivery_trips_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL AND closed_by IS NOT NULL))
);
CREATE INDEX ix_delivery_trips_tenant_date_status ON core.delivery_trips (tenant_id, trip_date, status);
CREATE INDEX ix_delivery_trips_tenant_driver_date ON core.delivery_trips (tenant_id, driver_id, trip_date DESC);
CREATE INDEX ix_delivery_trips_tenant_route ON core.delivery_trips (tenant_id, route_id);
CREATE INDEX ix_delivery_trips_tenant_warehouse ON core.delivery_trips (tenant_id, warehouse_id);
CALL core.apply_tenant_rls('core.delivery_trips');

-- One delivery attempt of one order on one trip. A rescheduled order gets attempt_no + 1.
CREATE TABLE core.deliveries (
  id                  uuid        NOT NULL,
  tenant_id           uuid        NOT NULL,
  trip_id             uuid        NOT NULL,
  order_id            uuid        NOT NULL,
  attempt_no          smallint    NOT NULL DEFAULT 1 CONSTRAINT ck_deliveries_attempt CHECK (attempt_no >= 1),
  stop_sequence       integer     CONSTRAINT ck_deliveries_stop CHECK (stop_sequence > 0),
  status              text        NOT NULL DEFAULT 'PENDING'
                        CONSTRAINT ck_deliveries_status CHECK (status IN ('PENDING','DELIVERED','PARTIALLY_DELIVERED','FAILED')),
  failure_reason      text        CONSTRAINT ck_deliveries_failure_reason_value CHECK (failure_reason IN
                        ('SHOP_CLOSED','RETAILER_REFUSED','NO_PAYMENT','ADDRESS_NOT_FOUND','VEHICLE_ISSUE','OTHER')),  -- API values
  invoice_no          text,
  invoice_total_minor bigint      CONSTRAINT ck_deliveries_invoice_total CHECK (invoice_total_minor >= 0),
  currency            char(3)     NOT NULL CONSTRAINT ck_deliveries_currency CHECK (currency ~ '^[A-Z]{3}$'),
  occurred_at         timestamptz,
  received_at         timestamptz,
  recipient_name      text,
  proof_key           text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_by          uuid,
  version             bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_deliveries PRIMARY KEY (id),
  CONSTRAINT uq_deliveries_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_deliveries_tenant_order_id UNIQUE (tenant_id, order_id, id),
  CONSTRAINT uq_deliveries_order_attempt UNIQUE (tenant_id, order_id, attempt_no),
  CONSTRAINT fk_deliveries_trip FOREIGN KEY (tenant_id, trip_id) REFERENCES core.delivery_trips (tenant_id, id),
  CONSTRAINT fk_deliveries_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT ck_deliveries_failed CHECK ((status = 'FAILED') = (failure_reason IS NOT NULL)),
  -- An invoice exists exactly for a (partly) delivered stop (design 6.3).
  CONSTRAINT ck_deliveries_invoice CHECK ((status IN ('DELIVERED','PARTIALLY_DELIVERED')) = (invoice_no IS NOT NULL)
                                          AND (invoice_no IS NULL) = (invoice_total_minor IS NULL)),
  CONSTRAINT ck_deliveries_outcome_time CHECK (status = 'PENDING' OR (occurred_at IS NOT NULL AND received_at IS NOT NULL))
);
CREATE UNIQUE INDEX uq_deliveries_tenant_invoice_no ON core.deliveries (tenant_id, invoice_no) WHERE invoice_no IS NOT NULL;
CREATE UNIQUE INDEX uq_deliveries_one_pending ON core.deliveries (tenant_id, order_id) WHERE status = 'PENDING';
CREATE INDEX ix_deliveries_tenant_trip ON core.deliveries (tenant_id, trip_id, stop_sequence);
CREATE INDEX ix_deliveries_tenant_status_created ON core.deliveries (tenant_id, status, created_at);
CALL core.apply_tenant_rls('core.deliveries');
