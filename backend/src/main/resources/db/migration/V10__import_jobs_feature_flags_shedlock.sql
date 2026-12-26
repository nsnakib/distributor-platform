-- V10 (Sprint 2; DB-2.05): import_jobs, feature_flags, shedlock.

-- D6/D36/D55 CSV imports: validated, all-or-nothing, background job, error report.
CREATE TABLE core.import_jobs (
  id               uuid        NOT NULL,
  tenant_id        uuid        NOT NULL,
  import_type      text        NOT NULL CONSTRAINT ck_import_jobs_type CHECK (import_type IN
                     ('CATEGORIES','PRODUCTS','RETAILERS','ROUTES','PRICE_LISTS','OPENING_STOCK','OPENING_BALANCES')),
  warehouse_id     uuid,
  file_key         text        NOT NULL,
  file_sha256      bytea       NOT NULL CONSTRAINT ck_import_jobs_sha CHECK (octet_length(file_sha256) = 32),
  status           text        NOT NULL DEFAULT 'QUEUED'
                     CONSTRAINT ck_import_jobs_status CHECK (status IN ('QUEUED','VALIDATING','FAILED','COMPLETED','CANCELLED')),
  total_rows       integer     NOT NULL DEFAULT 0 CONSTRAINT ck_import_jobs_total CHECK (total_rows >= 0),
  valid_rows       integer     NOT NULL DEFAULT 0 CONSTRAINT ck_import_jobs_valid CHECK (valid_rows >= 0),
  error_rows       integer     NOT NULL DEFAULT 0 CONSTRAINT ck_import_jobs_errors CHECK (error_rows >= 0),
  error_report_key text,
  requested_by     uuid        NOT NULL,
  started_at       timestamptz,
  finished_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid,
  updated_by       uuid,
  version          bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_import_jobs PRIMARY KEY (id),
  CONSTRAINT uq_import_jobs_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_import_jobs_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_import_jobs_warehouse FOREIGN KEY (tenant_id, warehouse_id) REFERENCES core.warehouses (tenant_id, id),
  CONSTRAINT fk_import_jobs_requested_by FOREIGN KEY (tenant_id, requested_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_import_jobs_opening_stock_wh CHECK ((import_type = 'OPENING_STOCK') = (warehouse_id IS NOT NULL)),
  CONSTRAINT ck_import_jobs_rows CHECK (valid_rows + error_rows <= total_rows),
  CONSTRAINT ck_import_jobs_failed_report CHECK (status <> 'FAILED' OR error_report_key IS NOT NULL OR error_rows = 0),
  CONSTRAINT ck_import_jobs_finished CHECK ((status IN ('FAILED','COMPLETED','CANCELLED')) = (finished_at IS NOT NULL))
);
CREATE INDEX ix_import_jobs_tenant_created ON core.import_jobs (tenant_id, created_at DESC);
CREATE INDEX ix_import_jobs_tenant_queued ON core.import_jobs (tenant_id, created_at) WHERE status = 'QUEUED';
CREATE INDEX ix_import_jobs_tenant_warehouse ON core.import_jobs (tenant_id, warehouse_id) WHERE warehouse_id IS NOT NULL;
CREATE INDEX ix_import_jobs_tenant_requested_by ON core.import_jobs (tenant_id, requested_by);
-- Double-import guard: the same file cannot be applied twice.
CREATE UNIQUE INDEX uq_import_jobs_same_file ON core.import_jobs (tenant_id, import_type, file_sha256) WHERE status = 'COMPLETED';
CALL core.apply_tenant_rls('core.import_jobs');

-- Per-tenant overrides; global defaults live in the control plane.
CREATE TABLE core.feature_flags (
  id         uuid        NOT NULL,
  tenant_id  uuid        NOT NULL,
  flag_key   text        NOT NULL CONSTRAINT ck_feature_flags_key CHECK (flag_key ~ '^[a-z0-9_.]{3,64}$'),
  enabled    boolean     NOT NULL,
  variant    text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_by uuid,
  version    bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_feature_flags PRIMARY KEY (id),
  CONSTRAINT uq_feature_flags_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_feature_flags_tenant_key UNIQUE (tenant_id, flag_key),
  CONSTRAINT fk_feature_flags_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id)
);
CALL core.apply_tenant_rls('core.feature_flags');

-- ShedLock's lock table (exact shape the library expects). Not tenant data: no tenant_id, no RLS (D61).
CREATE TABLE core.shedlock (
  name       varchar(64)  NOT NULL,
  lock_until timestamptz  NOT NULL,
  locked_at  timestamptz  NOT NULL,
  locked_by  varchar(255) NOT NULL,
  CONSTRAINT pk_shedlock PRIMARY KEY (name)
);
