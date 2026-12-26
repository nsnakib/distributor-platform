-- V7 (Sprint 2; DB-2.01, DB-2.02, plus user_warehouses from DB-1.02):
-- tax_rates, categories, products, product_units, warehouses, user_warehouses.

-- Per-tenant tax categories (D34, D70). Order lines snapshot category, rate and amount.
CREATE TABLE core.tax_rates (
  id            uuid        NOT NULL,
  tenant_id     uuid        NOT NULL,
  category_code text        NOT NULL CONSTRAINT ck_tax_rates_code CHECK (category_code ~ '^[A-Z0-9_]{1,32}$'),
  name          text        NOT NULL,
  rate_bp       integer     NOT NULL CONSTRAINT ck_tax_rates_rate CHECK (rate_bp BETWEEN 0 AND 10000),
  valid_from    date        NOT NULL DEFAULT current_date,   -- D70: date the current rate took effect
  status        text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_tax_rates_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  version       bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_tax_rates PRIMARY KEY (id),
  CONSTRAINT uq_tax_rates_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_tax_rates_tenant_category UNIQUE (tenant_id, category_code),
  CONSTRAINT fk_tax_rates_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id)
);
CALL core.apply_tenant_rls('core.tax_rates');

-- Two-level categories (D7); the level rule is a constraint, not code.
CREATE TABLE core.categories (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  code         text        NOT NULL,
  name         text        NOT NULL,
  level        smallint    NOT NULL CONSTRAINT ck_categories_level_value CHECK (level IN (1, 2)),
  parent_id    uuid,
  parent_level smallint,
  sort_order   integer     NOT NULL DEFAULT 0,
  status       text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_categories_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_by   uuid,
  version      bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_categories PRIMARY KEY (id),
  CONSTRAINT uq_categories_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_categories_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT uq_categories_tenant_id_level UNIQUE (tenant_id, id, level),
  CONSTRAINT fk_categories_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_categories_parent FOREIGN KEY (tenant_id, parent_id, parent_level) REFERENCES core.categories (tenant_id, id, level),
  CONSTRAINT ck_categories_level CHECK ((level = 1 AND parent_id IS NULL AND parent_level IS NULL)
                                     OR (level = 2 AND parent_id IS NOT NULL AND parent_level = 1))
);
CREATE INDEX ix_categories_tenant_parent ON core.categories (tenant_id, parent_id, parent_level);
CALL core.apply_tenant_rls('core.categories');

CREATE TABLE core.products (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  sku          text        NOT NULL CONSTRAINT ck_products_sku CHECK (char_length(sku) BETWEEN 1 AND 64),
  name         text        NOT NULL CONSTRAINT ck_products_name CHECK (char_length(name) BETWEEN 1 AND 200),
  barcode      text,
  category_id  uuid        NOT NULL,
  base_unit    text        NOT NULL CONSTRAINT ck_products_base_unit CHECK (base_unit ~ '^[A-Z]{1,8}$'),
  tax_category text        NOT NULL,
  status       text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_products_status CHECK (status IN ('ACTIVE','INACTIVE','ARCHIVED')),
  image_key    text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_by   uuid,
  version      bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_products PRIMARY KEY (id),
  CONSTRAINT uq_products_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_products_tenant_sku UNIQUE (tenant_id, sku),
  CONSTRAINT fk_products_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_products_category FOREIGN KEY (tenant_id, category_id) REFERENCES core.categories (tenant_id, id),
  CONSTRAINT fk_products_tax_category FOREIGN KEY (tenant_id, tax_category) REFERENCES core.tax_rates (tenant_id, category_code)
);
CREATE UNIQUE INDEX uq_products_tenant_barcode ON core.products (tenant_id, barcode) WHERE barcode IS NOT NULL;
CREATE INDEX ix_products_tenant_category ON core.products (tenant_id, category_id);
CREATE INDEX ix_products_tenant_tax_category ON core.products (tenant_id, tax_category);
CREATE INDEX ix_products_tenant_name_trgm ON core.products USING gin (tenant_id, name gin_trgm_ops);
CALL core.apply_tenant_rls('core.products');

-- Selling units with conversion factors (case = 24 pieces).
CREATE TABLE core.product_units (
  id             uuid        NOT NULL,
  tenant_id      uuid        NOT NULL,
  product_id     uuid        NOT NULL,
  unit_name      text        NOT NULL CONSTRAINT ck_product_units_name CHECK (unit_name ~ '^[A-Z0-9_]{1,16}$'),
  factor_to_base bigint      NOT NULL CONSTRAINT ck_product_units_factor CHECK (factor_to_base > 0),
  is_base        boolean     NOT NULL DEFAULT false,
  barcode        text,
  status         text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_product_units_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid,
  updated_by     uuid,
  version        bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_product_units PRIMARY KEY (id),
  CONSTRAINT uq_product_units_tenant_id_id UNIQUE (tenant_id, id),
  -- Target for (tenant_id, product_id, unit_id) FKs: a unit can only be used with its own product.
  CONSTRAINT uq_product_units_tenant_product_id UNIQUE (tenant_id, product_id, id),
  CONSTRAINT uq_product_units_tenant_product_unit UNIQUE (tenant_id, product_id, unit_name),
  CONSTRAINT fk_product_units_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT ck_product_units_base CHECK (NOT is_base OR factor_to_base = 1)
);
CREATE UNIQUE INDEX uq_product_units_one_base ON core.product_units (tenant_id, product_id) WHERE is_base;
CREATE UNIQUE INDEX uq_product_units_tenant_barcode ON core.product_units (tenant_id, barcode) WHERE barcode IS NOT NULL;
CALL core.apply_tenant_rls('core.product_units');

CREATE TABLE core.warehouses (
  id            uuid        NOT NULL,
  tenant_id     uuid        NOT NULL,
  code          text        NOT NULL,
  name          text        NOT NULL,
  address_line1 text,
  address_line2 text,
  city          text,
  region_name   text,
  postal_code   text,
  country_code  char(2)     NOT NULL CONSTRAINT ck_warehouses_country CHECK (country_code ~ '^[A-Z]{2}$'),
  time_zone     text        NOT NULL,
  status        text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_warehouses_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  version       bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_warehouses PRIMARY KEY (id),
  CONSTRAINT uq_warehouses_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_warehouses_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_warehouses_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id)
);
CALL core.apply_tenant_rls('core.warehouses');

-- Warehouse scoping for Warehouse staff and managers (D60). Enforced by services, not RLS.
CREATE TABLE core.user_warehouses (
  tenant_id    uuid        NOT NULL,
  user_id      uuid        NOT NULL,
  warehouse_id uuid        NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  CONSTRAINT pk_user_warehouses PRIMARY KEY (tenant_id, user_id, warehouse_id),
  CONSTRAINT fk_user_warehouses_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_user_warehouses_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id)
);
CREATE INDEX ix_user_warehouses_tenant_warehouse ON core.user_warehouses (tenant_id, warehouse_id);
CALL core.apply_tenant_rls('core.user_warehouses');
