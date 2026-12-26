-- V3 (Sprint 1; DB-1.01, DB-1.02): users, user_roles, platform_admins, refresh_tokens.
-- user_warehouses (DB-1.02) is created in V7 with warehouses, which it references.

CREATE TABLE core.users (
  id                 uuid        NOT NULL,
  tenant_id          uuid        NOT NULL,
  user_type          text        NOT NULL CONSTRAINT ck_users_user_type CHECK (user_type IN ('STAFF','RETAILER')),
  login_method       text        NOT NULL CONSTRAINT ck_users_login_method CHECK (login_method IN ('EMAIL_PASSWORD','PHONE_OTP')),
  display_name       text        NOT NULL CONSTRAINT ck_users_display_name CHECK (char_length(display_name) BETWEEN 1 AND 200),
  email              citext,
  phone_e164         text        CONSTRAINT ck_users_phone CHECK (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  password_hash      text,
  status             text        NOT NULL DEFAULT 'ACTIVE'
                       CONSTRAINT ck_users_status CHECK (status IN ('INVITED','ACTIVE','LOCKED','DISABLED')),
  failed_login_count integer     NOT NULL DEFAULT 0 CONSTRAINT ck_users_failed_login_count CHECK (failed_login_count >= 0),
  locked_until       timestamptz,
  last_login_at      timestamptz,
  locale             text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid,
  updated_by         uuid,
  version            bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_users PRIMARY KEY (id),
  CONSTRAINT uq_users_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_users_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id),
  CONSTRAINT ck_users_email_password CHECK (login_method <> 'EMAIL_PASSWORD'
    OR (email IS NOT NULL AND (password_hash IS NOT NULL OR status = 'INVITED'))),
  CONSTRAINT ck_users_phone_otp CHECK (login_method <> 'PHONE_OTP' OR (phone_e164 IS NOT NULL AND password_hash IS NULL)),
  CONSTRAINT ck_users_retailer_otp CHECK (user_type <> 'RETAILER' OR login_method = 'PHONE_OTP')
);
CREATE UNIQUE INDEX uq_users_tenant_email ON core.users (tenant_id, email) WHERE email IS NOT NULL;
CREATE UNIQUE INDEX uq_users_tenant_phone_otp ON core.users (tenant_id, phone_e164) WHERE login_method = 'PHONE_OTP';
CREATE INDEX ix_users_tenant_type_status ON core.users (tenant_id, user_type, status);
CALL core.apply_tenant_rls('core.users');

CREATE TABLE core.user_roles (
  tenant_id  uuid        NOT NULL,
  user_id    uuid        NOT NULL,
  role       text        NOT NULL CONSTRAINT ck_user_roles_role CHECK (role IN
               ('OWNER','SALES_REP','ORDER_APPROVER','WAREHOUSE_STAFF','WAREHOUSE_MANAGER',
                'DELIVERY_STAFF','ACCOUNTANT','RETAILER_USER')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CONSTRAINT pk_user_roles PRIMARY KEY (tenant_id, user_id, role),
  CONSTRAINT fk_user_roles_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id)
);
CREATE INDEX ix_user_roles_tenant_role ON core.user_roles (tenant_id, role);
CALL core.apply_tenant_rls('core.user_roles');

-- Platform team accounts (control plane only). No tenant_id, no RLS; app has no access at all.
CREATE TABLE core.platform_admins (
  id              uuid        NOT NULL,
  email           citext      NOT NULL,
  password_hash   text        NOT NULL,
  totp_secret_enc bytea,                    -- NULL only until enrolment; login refused meanwhile (D60)
  status          text        NOT NULL DEFAULT 'ACTIVE' CONSTRAINT ck_platform_admins_status CHECK (status IN ('ACTIVE','DISABLED')),
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  version         bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_platform_admins PRIMARY KEY (id),
  CONSTRAINT uq_platform_admins_email UNIQUE (email)
);
REVOKE ALL ON core.platform_admins FROM app;
GRANT SELECT, INSERT, UPDATE ON core.platform_admins TO platform_console;

-- Rotating refresh tokens bound to user, tenant and cell (D12). Only inserted and revoked.
CREATE TABLE core.refresh_tokens (
  id             uuid        NOT NULL,
  tenant_id      uuid        NOT NULL,
  user_id        uuid        NOT NULL,
  family_id      uuid        NOT NULL,
  token_hash     bytea       NOT NULL CONSTRAINT ck_refresh_tokens_hash CHECK (octet_length(token_hash) = 32),
  cell_id        text        NOT NULL,
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  revoked_reason text        CONSTRAINT ck_refresh_tokens_revoked_reason CHECK (revoked_reason IN
                   ('ROTATED','LOGOUT','REUSE_DETECTED','ADMIN','PASSWORD_CHANGED')),
  replaced_by_id uuid,
  user_agent     text,
  ip             inet,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_refresh_tokens PRIMARY KEY (id),
  CONSTRAINT uq_refresh_tokens_tenant_id_id UNIQUE (tenant_id, id),
  CONSTRAINT fk_refresh_tokens_user FOREIGN KEY (tenant_id, user_id) REFERENCES core.users (tenant_id, id),
  CONSTRAINT ck_refresh_tokens_revoked CHECK ((revoked_at IS NULL) = (revoked_reason IS NULL))
);
CREATE UNIQUE INDEX uq_refresh_tokens_tenant_hash ON core.refresh_tokens (tenant_id, token_hash);
CREATE INDEX ix_refresh_tokens_tenant_user ON core.refresh_tokens (tenant_id, user_id) WHERE revoked_at IS NULL;
CREATE INDEX ix_refresh_tokens_tenant_family ON core.refresh_tokens (tenant_id, family_id);
CREATE INDEX ix_refresh_tokens_expires_at ON core.refresh_tokens (tenant_id, expires_at);
CALL core.apply_tenant_rls('core.refresh_tokens');
