-- V4 (Sprint 1; DB-1.03): invitations, password_reset_tokens, otp_challenges.
-- invitations.retailer_id gets its foreign key in V9, when retailers exists.

CREATE TABLE core.invitations (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  login_method text        NOT NULL CONSTRAINT ck_invitations_login_method CHECK (login_method IN ('EMAIL_PASSWORD','PHONE_OTP')),
  email        citext,
  phone_e164   text        CONSTRAINT ck_invitations_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  retailer_id  uuid,
  roles        text[]      NOT NULL,
  token_hash   bytea       NOT NULL CONSTRAINT ck_invitations_token_hash CHECK (octet_length(token_hash) = 32),
  invited_by   uuid        NOT NULL,
  expires_at   timestamptz NOT NULL,
  accepted_at  timestamptz,
  revoked_at   timestamptz,
  user_id      uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_by   uuid,
  version      bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_invitations PRIMARY KEY (id),
  CONSTRAINT uq_invitations_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_invitations_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT fk_invitations_invited_by FOREIGN KEY (tenant_id, invited_by) REFERENCES core.users (tenant_id, id),
  CONSTRAINT fk_invitations_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_invitations_contact CHECK ((login_method = 'EMAIL_PASSWORD' AND email IS NOT NULL)
                                        OR (login_method = 'PHONE_OTP' AND phone_e164 IS NOT NULL)),
  CONSTRAINT ck_invitations_roles CHECK (cardinality(roles) > 0 AND roles <@ ARRAY['OWNER','SALES_REP','ORDER_APPROVER',
    'WAREHOUSE_STAFF','WAREHOUSE_MANAGER','DELIVERY_STAFF','ACCOUNTANT','RETAILER_USER']::text[]),
  CONSTRAINT ck_invitations_retailer_role CHECK (('RETAILER_USER' = ANY (roles)) = (retailer_id IS NOT NULL)),
  CONSTRAINT ck_invitations_retailer_phone CHECK (retailer_id IS NULL OR login_method = 'PHONE_OTP'),
  CONSTRAINT ck_invitations_accepted CHECK (accepted_at IS NULL OR (user_id IS NOT NULL AND revoked_at IS NULL))
);
CREATE UNIQUE INDEX uq_invitations_tenant_token_hash ON core.invitations (tenant_id, token_hash);
CREATE UNIQUE INDEX uq_invitations_tenant_email_open ON core.invitations (tenant_id, email)
  WHERE email IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;
CREATE UNIQUE INDEX uq_invitations_tenant_phone_open ON core.invitations (tenant_id, phone_e164)
  WHERE phone_e164 IS NOT NULL AND accepted_at IS NULL AND revoked_at IS NULL;
CREATE INDEX ix_invitations_tenant_invited_by ON core.invitations (tenant_id, invited_by);
CREATE INDEX ix_invitations_tenant_user ON core.invitations (tenant_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX ix_invitations_tenant_retailer ON core.invitations (tenant_id, retailer_id) WHERE retailer_id IS NOT NULL;
CALL core.apply_tenant_rls('core.invitations');

CREATE TABLE core.password_reset_tokens (
  id           uuid        NOT NULL,
  tenant_id    uuid        NOT NULL,
  user_id      uuid        NOT NULL,
  token_hash   bytea       NOT NULL CONSTRAINT ck_password_reset_tokens_hash CHECK (octet_length(token_hash) = 32),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_password_reset_tokens PRIMARY KEY (id),
  CONSTRAINT uq_password_reset_tokens_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_password_reset_tokens_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id)
);
CREATE UNIQUE INDEX uq_password_reset_tokens_tenant_hash ON core.password_reset_tokens (tenant_id, token_hash);
CREATE INDEX ix_password_reset_tokens_tenant_user_created ON core.password_reset_tokens (tenant_id, user_id, created_at DESC);
CALL core.apply_tenant_rls('core.password_reset_tokens');

-- SMS one-time codes (D2, D46): 6 digits, 5-minute expiry, 5 attempts, resend after 60 s.
CREATE TABLE core.otp_challenges (
  id                  uuid        NOT NULL,
  tenant_id           uuid        NOT NULL,
  phone_e164          text        NOT NULL CONSTRAINT ck_otp_challenges_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  user_id             uuid,       -- NULL when the phone is unknown (the API answers identically)
  purpose             text        NOT NULL DEFAULT 'LOGIN' CONSTRAINT ck_otp_challenges_purpose CHECK (purpose IN ('LOGIN')),
  code_hash           bytea       NOT NULL CONSTRAINT ck_otp_challenges_code_hash CHECK (octet_length(code_hash) = 32),
  expires_at          timestamptz NOT NULL,
  status              text        NOT NULL DEFAULT 'ACTIVE'
                        CONSTRAINT ck_otp_challenges_status CHECK (status IN ('ACTIVE','VERIFIED','EXPIRED','LOCKED')),
  attempts            smallint    NOT NULL DEFAULT 0 CONSTRAINT ck_otp_challenges_attempts CHECK (attempts BETWEEN 0 AND 5),
  last_sent_at        timestamptz NOT NULL,
  send_count          smallint    NOT NULL DEFAULT 1 CONSTRAINT ck_otp_challenges_send_count CHECK (send_count >= 1),
  verified_at         timestamptz,
  provider            text,
  provider_message_id text,
  request_ip          inet,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_otp_challenges PRIMARY KEY (id),
  CONSTRAINT uq_otp_challenges_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_otp_challenges_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_otp_challenges_verified CHECK ((status = 'VERIFIED') = (verified_at IS NOT NULL)),
  CONSTRAINT ck_otp_challenges_locked CHECK (status <> 'LOCKED' OR attempts = 5)
);
CREATE UNIQUE INDEX uq_otp_challenges_active ON core.otp_challenges (tenant_id, phone_e164) WHERE status = 'ACTIVE';
CREATE INDEX ix_otp_challenges_tenant_phone_created ON core.otp_challenges (tenant_id, phone_e164, created_at DESC);
CREATE INDEX ix_otp_challenges_tenant_created ON core.otp_challenges (tenant_id, created_at);
CREATE INDEX ix_otp_challenges_tenant_user ON core.otp_challenges (tenant_id, user_id) WHERE user_id IS NOT NULL;
ALTER TABLE core.otp_challenges SET (autovacuum_vacuum_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.otp_challenges');
