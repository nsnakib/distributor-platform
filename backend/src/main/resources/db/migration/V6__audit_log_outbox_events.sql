-- V6 (Sprint 1, pulled forward from DB-7.01): audit_log and outbox_events.
-- Needed from Sprint 1: role grants are audited (BE-1.05) and invitation e-mails go through the outbox (BE-1.01).

-- Append-only audit trail (D13, D63). PK (id, created_at) so it can be partitioned monthly (design 8.3).
CREATE TABLE core.audit_log (
  id          uuid        NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  tenant_id   uuid        NOT NULL,
  actor_type  text        NOT NULL CONSTRAINT ck_audit_log_actor_type CHECK (actor_type IN ('USER','SYSTEM','PLATFORM_ADMIN')),
  actor_id    uuid,
  actor_label text,
  action      text        NOT NULL CONSTRAINT ck_audit_log_action CHECK (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  entity_type text        NOT NULL,
  entity_id   uuid        NOT NULL,
  before      jsonb,
  after       jsonb,
  reason      text,
  request_id  text,
  ip          inet,
  CONSTRAINT pk_audit_log PRIMARY KEY (id, created_at),
  CONSTRAINT fk_audit_log_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT ck_audit_log_actor CHECK ((actor_type = 'SYSTEM' AND coalesce(actor_label LIKE 'system:%', false))
                                    OR (actor_type <> 'SYSTEM' AND actor_id IS NOT NULL))
);
CREATE INDEX ix_audit_log_tenant_entity ON core.audit_log (tenant_id, entity_type, entity_id, created_at);
CREATE INDEX ix_audit_log_tenant_actor_created ON core.audit_log (tenant_id, actor_id, created_at);
CREATE INDEX ix_audit_log_tenant_created ON core.audit_log (tenant_id, created_at);
ALTER TABLE core.audit_log SET (autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.audit_log');
CALL core.make_append_only('core.audit_log');

-- Transactional outbox (D13). Written by app in the business transaction; published by outbox_relay.
CREATE TABLE core.outbox_events (
  id             uuid        NOT NULL,            -- UUIDv7: publish order within a tenant
  tenant_id      uuid        NOT NULL,
  aggregate_type text        NOT NULL,
  aggregate_id   uuid        NOT NULL,
  event_type     text        NOT NULL CONSTRAINT ck_outbox_events_type CHECK (event_type ~ '^[a-z_]+(\.[a-z_]+)+\.v[0-9]+$'),
  payload        jsonb       NOT NULL,
  headers        jsonb       NOT NULL DEFAULT '{}',
  created_at     timestamptz NOT NULL DEFAULT now(),
  available_at   timestamptz NOT NULL DEFAULT now(),
  published_at   timestamptz,
  attempts       integer     NOT NULL DEFAULT 0 CONSTRAINT ck_outbox_events_attempts CHECK (attempts >= 0),
  last_error     text,
  CONSTRAINT pk_outbox_events PRIMARY KEY (id),
  CONSTRAINT uq_outbox_events_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_outbox_events_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id)
);
-- Deliberately not tenant-first: the relay polls across tenants (D13).
CREATE INDEX ix_outbox_events_unpublished ON core.outbox_events (available_at, id) WHERE published_at IS NULL;
CREATE INDEX ix_outbox_events_tenant_aggregate ON core.outbox_events (tenant_id, aggregate_type, aggregate_id, created_at);
CREATE INDEX ix_outbox_events_tenant_published ON core.outbox_events (tenant_id, published_at) WHERE published_at IS NOT NULL;
ALTER TABLE core.outbox_events SET (autovacuum_vacuum_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.outbox_events');

GRANT SELECT ON core.outbox_events TO outbox_relay;
GRANT UPDATE (published_at, attempts, last_error, available_at) ON core.outbox_events TO outbox_relay;
CREATE POLICY relay_all_tenants ON core.outbox_events FOR ALL TO outbox_relay USING (true) WITH CHECK (true);

-- maintenance: VACUUM/ANALYZE/REINDEX on high-churn tables, no data access (D62).
GRANT MAINTAIN ON core.audit_log, core.outbox_events TO maintenance;
