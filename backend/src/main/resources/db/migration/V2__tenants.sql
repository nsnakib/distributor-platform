-- V2 (Sprint 0; DB-0.04): tenants — the cell-local copy of the tenant directory entry.
-- No tenant_id column: the row's own id is the tenant id; RLS uses id (database design 4.6).

CREATE TABLE core.tenants (
  id                  uuid        NOT NULL,
  name                text        NOT NULL CONSTRAINT ck_tenants_name CHECK (char_length(name) BETWEEN 1 AND 200),
  subdomain           citext      NOT NULL CONSTRAINT ck_tenants_subdomain CHECK (subdomain ~ '^[a-z0-9](-?[a-z0-9]){1,61}$'),
  country_code        char(2)     NOT NULL CONSTRAINT ck_tenants_country CHECK (country_code ~ '^[A-Z]{2}$'),
  region              text        NOT NULL,
  cell_id             text        NOT NULL,
  time_zone           text        NOT NULL,
  default_currency    char(3)     NOT NULL CONSTRAINT ck_tenants_currency CHECK (default_currency ~ '^[A-Z]{3}$'),
  locale              text        NOT NULL DEFAULT 'en',
  plan                text        NOT NULL DEFAULT 'STANDARD'
                        CONSTRAINT ck_tenants_plan CHECK (plan IN ('TRIAL','STANDARD','ENTERPRISE')),
  status              text        NOT NULL DEFAULT 'PROVISIONING'
                        CONSTRAINT ck_tenants_status CHECK (status IN ('PROVISIONING','ACTIVE','SUSPENDED','CLOSED')),
  writes_frozen_until timestamptz,
  closed_at           timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  version             bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_tenants PRIMARY KEY (id),
  CONSTRAINT uq_tenants_subdomain UNIQUE (subdomain),
  CONSTRAINT ck_tenants_closed CHECK ((status = 'CLOSED') = (closed_at IS NOT NULL)),
  CONSTRAINT ck_tenants_time_zone CHECK (time_zone ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+)*$')
);

-- A tenant sees and writes only its own row; provisioning sets app.tenant_id to the new id first.
ALTER TABLE core.tenants ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_self ON core.tenants FOR ALL TO app
  USING (id = (SELECT core.current_tenant_id()))
  WITH CHECK (id = (SELECT core.current_tenant_id()));
REVOKE DELETE, TRUNCATE ON core.tenants FROM app;          -- offboarding is purge_tenant (design 9.3)

-- Admin console: read every tenant, write none (D62).
GRANT SELECT ON core.tenants TO platform_console;
CREATE POLICY console_read_all ON core.tenants FOR SELECT TO platform_console USING (true);
