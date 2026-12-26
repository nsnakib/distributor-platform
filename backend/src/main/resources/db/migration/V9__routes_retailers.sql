-- V9 (Sprint 2; DB-2.03): routes, route_assignments, retailers, retailer_users.

CREATE TABLE core.routes (
  id             uuid        NOT NULL,
  tenant_id      uuid        NOT NULL,
  code           text        NOT NULL,
  name           text        NOT NULL,
  warehouse_id   uuid        NOT NULL,
  visit_weekdays smallint[]  NOT NULL DEFAULT '{}'
                   CONSTRAINT ck_routes_weekdays CHECK (visit_weekdays <@ '{1,2,3,4,5,6,7}'::smallint[]),
  status         text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_routes_status CHECK (status IN ('ACTIVE','ARCHIVED')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid,
  updated_by     uuid,
  version        bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_routes PRIMARY KEY (id),
  CONSTRAINT uq_routes_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_routes_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_routes_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_routes_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id)
);
CREATE INDEX ix_routes_tenant_warehouse ON core.routes (tenant_id, warehouse_id);
CALL core.apply_tenant_rls('core.routes');

CREATE TABLE core.route_assignments (
  id         uuid        NOT NULL,
  tenant_id  uuid        NOT NULL,
  route_id   uuid        NOT NULL,
  user_id    uuid        NOT NULL,            -- a SALES_REP (checked in the service)
  valid_from date        NOT NULL DEFAULT current_date,
  valid_to   date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  version    bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_route_assignments PRIMARY KEY (id),
  CONSTRAINT uq_route_assignments_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_route_assignments_route FOREIGN KEY (tenant_id, route_id) REFERENCES core.routes (tenant_id, id),
  CONSTRAINT fk_route_assignments_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_route_assignments_validity CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX uq_route_assignments_open ON core.route_assignments (tenant_id, route_id, user_id) WHERE valid_to IS NULL;
CREATE INDEX ix_route_assignments_tenant_route ON core.route_assignments (tenant_id, route_id);
CREATE INDEX ix_route_assignments_tenant_user ON core.route_assignments (tenant_id, user_id);
CALL core.apply_tenant_rls('core.route_assignments');

CREATE TABLE core.retailers (
  id                 uuid        NOT NULL,
  tenant_id          uuid        NOT NULL,
  code               text        NOT NULL,
  name               text        NOT NULL CONSTRAINT ck_retailers_name CHECK (char_length(name) BETWEEN 1 AND 200),
  owner_name         text,
  phone_e164         text        CONSTRAINT ck_retailers_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  address_line1      text,
  address_line2      text,
  city               text,
  region_name        text,
  postal_code        text,
  country_code       char(2)     NOT NULL CONSTRAINT ck_retailers_country CHECK (country_code ~ '^[A-Z]{2}$'),
  route_id           uuid        NOT NULL,
  price_list_id      uuid,       -- NULL = tenant default list
  credit_limit_minor bigint      CONSTRAINT ck_retailers_credit_limit CHECK (credit_limit_minor >= 0),  -- NULL = no check, 0 = cash only
  currency           char(3)     NOT NULL CONSTRAINT ck_retailers_currency CHECK (currency ~ '^[A-Z]{3}$'),
  status             text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_retailers_status CHECK (status IN ('ACTIVE','BLOCKED','ARCHIVED')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid,
  updated_by         uuid,
  version            bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_retailers PRIMARY KEY (id),
  CONSTRAINT uq_retailers_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_retailers_tenant_code UNIQUE (tenant_id, code),
  CONSTRAINT fk_retailers_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_retailers_route FOREIGN KEY (tenant_id, route_id) REFERENCES core.routes (tenant_id, id),
  CONSTRAINT fk_retailers_price_list FOREIGN KEY (tenant_id, price_list_id) REFERENCES core.price_lists (tenant_id, id)
);
CREATE INDEX ix_retailers_tenant_route ON core.retailers (tenant_id, route_id);
CREATE INDEX ix_retailers_tenant_price_list ON core.retailers (tenant_id, price_list_id);
CREATE INDEX ix_retailers_tenant_name_trgm ON core.retailers USING gin (tenant_id, name gin_trgm_ops);
CALL core.apply_tenant_rls('core.retailers');

-- A retailer-type user belongs to exactly one retailer (D60).
CREATE TABLE core.retailer_users (
  tenant_id   uuid        NOT NULL,
  retailer_id uuid        NOT NULL,
  user_id     uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  CONSTRAINT pk_retailer_users PRIMARY KEY (tenant_id, retailer_id, user_id),
  CONSTRAINT uq_retailer_users_tenant_user UNIQUE (tenant_id, user_id),
  CONSTRAINT fk_retailer_users_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_retailer_users_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id)
);
CALL core.apply_tenant_rls('core.retailer_users');

-- Deferred from V4: retailer-user invitations point at their retailer.
ALTER TABLE core.invitations
  ADD CONSTRAINT fk_invitations_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id);
