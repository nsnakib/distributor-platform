-- V17 (Sprint 8; DB-8.01): retailer portal carts. One active cart per retailer user.

CREATE TABLE core.carts (
  id                 uuid        NOT NULL,
  tenant_id          uuid        NOT NULL,
  retailer_id        uuid        NOT NULL,
  user_id            uuid        NOT NULL,
  warehouse_id       uuid        NOT NULL,
  status             text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_carts_status CHECK (status IN ('ACTIVE','CONVERTED','ABANDONED')),
  converted_order_id uuid,
  last_activity_at   timestamptz NOT NULL DEFAULT now(),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid,
  updated_by         uuid,
  version            bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_carts PRIMARY KEY (id),
  CONSTRAINT uq_carts_tenant_id_id UNIQUE (tenant_id, id),
  -- The cart's user must be a login of the cart's retailer.
  CONSTRAINT fk_carts_retailer_user FOREIGN KEY (tenant_id, retailer_id, user_id) REFERENCES core.retailer_users (tenant_id, retailer_id, user_id),
  CONSTRAINT fk_carts_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_carts_converted_order FOREIGN KEY (tenant_id, converted_order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT ck_carts_converted CHECK ((status = 'CONVERTED') = (converted_order_id IS NOT NULL))
);
CREATE UNIQUE INDEX uq_carts_one_active ON core.carts (tenant_id, user_id) WHERE status = 'ACTIVE';
CREATE INDEX ix_carts_tenant_status_activity ON core.carts (tenant_id, status, last_activity_at);
CREATE INDEX ix_carts_tenant_retailer_user ON core.carts (tenant_id, retailer_id, user_id);
CREATE INDEX ix_carts_tenant_warehouse ON core.carts (tenant_id, warehouse_id);
CREATE INDEX ix_carts_tenant_converted_order ON core.carts (tenant_id, converted_order_id) WHERE converted_order_id IS NOT NULL;
CALL core.apply_tenant_rls('core.carts');

CREATE TABLE core.cart_items (
  id         uuid        NOT NULL,
  tenant_id  uuid        NOT NULL,
  cart_id    uuid        NOT NULL,
  product_id uuid        NOT NULL,
  unit_id    uuid        NOT NULL,
  qty        bigint      NOT NULL CONSTRAINT ck_cart_items_qty CHECK (qty > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  version    bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_cart_items PRIMARY KEY (id),
  CONSTRAINT uq_cart_items_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_cart_items UNIQUE (tenant_id, cart_id, product_id, unit_id),
  CONSTRAINT fk_cart_items_cart FOREIGN KEY (tenant_id, cart_id) REFERENCES core.carts (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT fk_cart_items_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT fk_cart_items_unit FOREIGN KEY (tenant_id, product_id, unit_id) REFERENCES core.product_units (tenant_id, product_id, id)
);
CREATE INDEX ix_cart_items_tenant_product ON core.cart_items (tenant_id, product_id, unit_id);
CALL core.apply_tenant_rls('core.cart_items');
