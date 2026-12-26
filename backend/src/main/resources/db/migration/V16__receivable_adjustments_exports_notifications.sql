-- V16 (Sprint 7; DB-7.01): receivable_adjustment_requests, export_jobs, notifications.
-- (audit_log and outbox_events were pulled forward to V6, discrepancies to V13.)

CREATE TABLE core.receivable_adjustment_requests (
  id                          uuid        NOT NULL,
  tenant_id                   uuid        NOT NULL,
  retailer_id                 uuid        NOT NULL,
  amount_minor                bigint      NOT NULL CONSTRAINT ck_rar_amount CHECK (amount_minor <> 0),
  currency                    char(3)     NOT NULL CONSTRAINT ck_rar_currency CHECK (currency ~ '^[A-Z]{3}$'),
  reason                      text        NOT NULL CONSTRAINT ck_rar_reason CHECK (char_length(reason) BETWEEN 3 AND 500),
  status                      text        NOT NULL DEFAULT 'PENDING' CONSTRAINT ck_rar_status CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  requested_by                uuid        NOT NULL,
  approved_by                 uuid,
  decided_at                  timestamptz,
  self_approved               boolean     NOT NULL DEFAULT false,     -- D45
  receivable_entry_id         uuid,
  receivable_entry_created_at timestamptz,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  created_by                  uuid,
  updated_by                  uuid,
  version                     bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_receivable_adjustment_requests PRIMARY KEY (id),
  CONSTRAINT uq_receivable_adjustment_requests_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_rar_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_rar_requested_by FOREIGN KEY (tenant_id, requested_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_rar_approved_by FOREIGN KEY (tenant_id, approved_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_rar_four_eyes CHECK (approved_by IS NULL OR approved_by <> requested_by OR self_approved),
  CONSTRAINT ck_rar_self CHECK (NOT self_approved OR approved_by = requested_by),
  CONSTRAINT ck_rar_decided CHECK ((status IN ('APPROVED','REJECTED')) = (approved_by IS NOT NULL AND decided_at IS NOT NULL)),
  CONSTRAINT ck_rar_posted CHECK ((status = 'APPROVED') = (receivable_entry_id IS NOT NULL AND receivable_entry_created_at IS NOT NULL))
);
CREATE INDEX ix_rar_tenant_status_created ON core.receivable_adjustment_requests (tenant_id, status, created_at);
CREATE INDEX ix_rar_tenant_self_approved ON core.receivable_adjustment_requests (tenant_id, decided_at) WHERE self_approved;
CREATE INDEX ix_rar_tenant_retailer ON core.receivable_adjustment_requests (tenant_id, retailer_id);
CREATE INDEX ix_rar_tenant_requested_by ON core.receivable_adjustment_requests (tenant_id, requested_by);
CREATE INDEX ix_rar_tenant_approved_by ON core.receivable_adjustment_requests (tenant_id, approved_by) WHERE approved_by IS NOT NULL;
CALL core.apply_tenant_rls('core.receivable_adjustment_requests');

-- Asynchronous exports (D55) and tenant data export (design 9.3).
CREATE TABLE core.export_jobs (
  id              uuid        NOT NULL,
  tenant_id       uuid        NOT NULL,
  export_type     text        NOT NULL CONSTRAINT ck_export_jobs_type CHECK (export_type IN
                    ('ORDERS','STOCK','STOCK_MOVEMENTS','RECEIVABLES','RETAILER_STATEMENT','AUDIT_LOG','TENANT_DATA')),
  parameters      jsonb       NOT NULL DEFAULT '{}',
  status          text        NOT NULL DEFAULT 'QUEUED'
                    CONSTRAINT ck_export_jobs_status CHECK (status IN ('QUEUED','RUNNING','FAILED','COMPLETED','EXPIRED')),
  requested_by    uuid        NOT NULL,
  file_key        text,
  file_size_bytes bigint      CONSTRAINT ck_export_jobs_size CHECK (file_size_bytes >= 0),
  row_count       bigint      CONSTRAINT ck_export_jobs_rows CHECK (row_count >= 0),
  error_message   text,
  started_at      timestamptz,
  finished_at     timestamptz,
  expires_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_by      uuid,
  version         bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_export_jobs PRIMARY KEY (id),
  CONSTRAINT uq_export_jobs_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_export_jobs_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_export_jobs_requested_by FOREIGN KEY (tenant_id, requested_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_export_jobs_completed CHECK (status <> 'COMPLETED' OR (file_key IS NOT NULL AND expires_at IS NOT NULL AND finished_at IS NOT NULL)),
  CONSTRAINT ck_export_jobs_failed CHECK (status <> 'FAILED' OR error_message IS NOT NULL)
);
CREATE INDEX ix_export_jobs_tenant_requester_created ON core.export_jobs (tenant_id, requested_by, created_at DESC);
CREATE INDEX ix_export_jobs_tenant_queued ON core.export_jobs (tenant_id, created_at) WHERE status = 'QUEUED';
CREATE INDEX ix_export_jobs_expiry ON core.export_jobs (tenant_id, expires_at) WHERE status = 'COMPLETED';
CALL core.apply_tenant_rls('core.export_jobs');

CREATE TABLE core.notifications (
  id                uuid        NOT NULL,
  tenant_id         uuid        NOT NULL,
  recipient_user_id uuid        NOT NULL,
  channel           text        NOT NULL CONSTRAINT ck_notifications_channel CHECK (channel IN ('IN_APP','EMAIL','SMS')),
  template_key      text        NOT NULL,
  payload           jsonb       NOT NULL,
  status            text        NOT NULL DEFAULT 'PENDING' CONSTRAINT ck_notifications_status CHECK (status IN ('PENDING','SENT','FAILED','READ')),
  attempts          smallint    NOT NULL DEFAULT 0 CONSTRAINT ck_notifications_attempts CHECK (attempts >= 0),
  sent_at           timestamptz,
  read_at           timestamptz,
  last_error        text,
  source_event_id   uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_notifications PRIMARY KEY (id),
  CONSTRAINT uq_notifications_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_notifications_recipient FOREIGN KEY (tenant_id, recipient_user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_notifications_read CHECK ((status = 'READ') = (read_at IS NOT NULL) AND (read_at IS NULL OR channel = 'IN_APP'))
);
CREATE INDEX ix_notifications_tenant_recipient_unread ON core.notifications (tenant_id, recipient_user_id, created_at DESC)
  WHERE read_at IS NULL AND channel = 'IN_APP';
CREATE INDEX ix_notifications_tenant_recipient ON core.notifications (tenant_id, recipient_user_id, created_at DESC);
CREATE UNIQUE INDEX uq_notifications_event_recipient_channel ON core.notifications (tenant_id, source_event_id, recipient_user_id, channel)
  WHERE source_event_id IS NOT NULL;                                                   -- exactly-once fan-out
CREATE INDEX ix_notifications_tenant_created ON core.notifications (tenant_id, created_at);  -- 180-day purge
ALTER TABLE core.notifications SET (autovacuum_vacuum_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.notifications');
