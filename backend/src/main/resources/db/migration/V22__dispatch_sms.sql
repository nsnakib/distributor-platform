-- V22 (Sprint 7; BE-7.05, D31): "your order is on its way" SMS to the retailer when a trip is dispatched.
-- One row per order and template, so a retried event never sends twice.
CREATE TABLE core.sms_messages (
  id                  uuid        NOT NULL,
  tenant_id           uuid        NOT NULL,
  retailer_id         uuid        NOT NULL,
  order_id            uuid        NOT NULL,
  phone_e164          text        NOT NULL CONSTRAINT ck_sms_messages_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  template_key        text        NOT NULL,
  body                text        NOT NULL,
  status              text        NOT NULL DEFAULT 'PENDING'
                        CONSTRAINT ck_sms_messages_status CHECK (status IN ('PENDING','SENT','FAILED')),
  attempts            smallint    NOT NULL DEFAULT 0 CONSTRAINT ck_sms_messages_attempts CHECK (attempts >= 0),
  provider            text,
  provider_message_id text,
  last_error          text,
  sent_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_sms_messages PRIMARY KEY (id),
  CONSTRAINT uq_sms_messages_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT uq_sms_messages_order_template UNIQUE (tenant_id, order_id, template_key),
  CONSTRAINT fk_sms_messages_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT fk_sms_messages_order FOREIGN KEY (tenant_id, order_id) REFERENCES core.orders (tenant_id, id),
  CONSTRAINT ck_sms_messages_sent CHECK ((status = 'SENT') = (sent_at IS NOT NULL))
);
CREATE INDEX ix_sms_messages_tenant_pending ON core.sms_messages (tenant_id, created_at) WHERE status = 'PENDING';
CREATE INDEX ix_sms_messages_tenant_sent ON core.sms_messages (tenant_id, sent_at) WHERE status = 'SENT';
CREATE INDEX ix_sms_messages_tenant_retailer ON core.sms_messages (tenant_id, retailer_id);
CALL core.apply_tenant_rls('core.sms_messages');
