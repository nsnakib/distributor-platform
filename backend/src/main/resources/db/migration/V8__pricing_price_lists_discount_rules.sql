-- V8 (Sprint 2; DB-2.04): price_lists, price_list_items, discount_rules.

CREATE TABLE core.price_lists (
  id         uuid        NOT NULL,
  tenant_id  uuid        NOT NULL,
  code       text        NOT NULL,
  name       text        NOT NULL,
  currency   char(3)     NOT NULL CONSTRAINT ck_price_lists_currency CHECK (currency ~ '^[A-Z]{3}$'),
  is_default boolean     NOT NULL DEFAULT false,
  status     text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_price_lists_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  version    bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_price_lists PRIMARY KEY (id),
  CONSTRAINT uq_price_lists_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_price_lists_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_price_lists_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT ck_price_lists_default_active CHECK (NOT is_default OR status = 'ACTIVE')
);
-- At most one active default list per tenant.
CREATE UNIQUE INDEX uq_price_lists_one_default ON core.price_lists (tenant_id) WHERE is_default AND status = 'ACTIVE';
CALL core.apply_tenant_rls('core.price_lists');

CREATE TABLE core.price_list_items (
  id            uuid        NOT NULL,
  tenant_id     uuid        NOT NULL,
  price_list_id uuid        NOT NULL,
  product_id    uuid        NOT NULL,
  unit_id       uuid        NOT NULL,
  price_minor   bigint      NOT NULL CONSTRAINT ck_price_list_items_price CHECK (price_minor >= 0),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_by    uuid,
  version       bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_price_list_items PRIMARY KEY (id),
  CONSTRAINT uq_price_list_items_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_price_list_items UNIQUE (tenant_id, price_list_id, product_id, unit_id),
  CONSTRAINT fk_price_list_items_price_list FOREIGN KEY (tenant_id, price_list_id) REFERENCES core.price_lists (tenant_id, id),
  CONSTRAINT fk_price_list_items_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  -- The unit must belong to the same product (database rule, not just a service check).
  CONSTRAINT fk_price_list_items_unit FOREIGN KEY (tenant_id, product_id, unit_id)
    REFERENCES core.product_units (tenant_id, product_id, id)
);
CREATE INDEX ix_price_list_items_tenant_product ON core.price_list_items (tenant_id, product_id, unit_id);
CALL core.apply_tenant_rls('core.price_list_items');

-- Discounts and schemes (D3, D49): one best rule per line, no stacking.
CREATE TABLE core.discount_rules (
  id                uuid        NOT NULL,
  tenant_id         uuid        NOT NULL,
  name              text        NOT NULL,
  rule_type         text        NOT NULL CONSTRAINT ck_discount_rules_type CHECK (rule_type IN ('PERCENT','FLAT_PER_UNIT','BUY_X_GET_Y')),
  price_list_id     uuid,                     -- NULL = all retailers
  product_id        uuid,
  category_id       uuid,
  percent_bp        integer     CONSTRAINT ck_discount_rules_percent CHECK (percent_bp BETWEEN 1 AND 10000),
  flat_amount_minor bigint      CONSTRAINT ck_discount_rules_flat CHECK (flat_amount_minor > 0),
  currency          char(3)     CONSTRAINT ck_discount_rules_currency CHECK (currency ~ '^[A-Z]{3}$'),
  buy_qty_base      bigint      CONSTRAINT ck_discount_rules_buy CHECK (buy_qty_base > 0),
  free_qty_base     bigint      CONSTRAINT ck_discount_rules_free CHECK (free_qty_base > 0),
  min_qty_base      bigint      NOT NULL DEFAULT 0 CONSTRAINT ck_discount_rules_min CHECK (min_qty_base >= 0),
  valid_from        date        NOT NULL,
  valid_to          date,
  priority          integer     NOT NULL DEFAULT 100,
  status            text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_discount_rules_status CHECK (status IN ('ACTIVE','INACTIVE','ARCHIVED')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  updated_by        uuid,
  version           bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_discount_rules PRIMARY KEY (id),
  CONSTRAINT uq_discount_rules_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_discount_rules_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_discount_rules_price_list FOREIGN KEY (tenant_id, price_list_id) REFERENCES core.price_lists (tenant_id, id),
  CONSTRAINT fk_discount_rules_product FOREIGN KEY (tenant_id, product_id) REFERENCES core.products (tenant_id, id),
  CONSTRAINT fk_discount_rules_category FOREIGN KEY (tenant_id, category_id) REFERENCES core.categories (tenant_id, id),
  CONSTRAINT ck_discount_rules_target CHECK (num_nonnulls(product_id, category_id) = 1),
  CONSTRAINT ck_discount_rules_params CHECK (
       (rule_type = 'PERCENT'       AND percent_bp IS NOT NULL AND flat_amount_minor IS NULL AND buy_qty_base IS NULL)
    OR (rule_type = 'FLAT_PER_UNIT' AND flat_amount_minor IS NOT NULL AND currency IS NOT NULL AND percent_bp IS NULL AND buy_qty_base IS NULL)
    OR (rule_type = 'BUY_X_GET_Y'   AND buy_qty_base IS NOT NULL AND free_qty_base IS NOT NULL AND product_id IS NOT NULL
                                    AND percent_bp IS NULL AND flat_amount_minor IS NULL)),
  CONSTRAINT ck_discount_rules_validity CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX ix_discount_rules_tenant_product ON core.discount_rules (tenant_id, product_id, valid_from) WHERE status = 'ACTIVE';
CREATE INDEX ix_discount_rules_tenant_category ON core.discount_rules (tenant_id, category_id, valid_from) WHERE status = 'ACTIVE';
CREATE INDEX ix_discount_rules_tenant_product_fk ON core.discount_rules (tenant_id, product_id) WHERE product_id IS NOT NULL;
CREATE INDEX ix_discount_rules_tenant_category_fk ON core.discount_rules (tenant_id, category_id) WHERE category_id IS NOT NULL;
CREATE INDEX ix_discount_rules_tenant_price_list ON core.discount_rules (tenant_id, price_list_id) WHERE price_list_id IS NOT NULL;
CALL core.apply_tenant_rls('core.discount_rules');
