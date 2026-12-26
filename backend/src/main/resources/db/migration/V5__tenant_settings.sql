-- V5 (Sprint 1; DB-1.04): typed per-tenant business settings, one row per tenant.

CREATE TABLE core.tenant_settings (
  tenant_id                uuid         NOT NULL,
  go_live_date             date,                       -- opening imports only before it (D6, D36)
  max_manual_discount_pct  numeric(5,2) NOT NULL DEFAULT 5.00
                             CONSTRAINT ck_tenant_settings_max_discount CHECK (max_manual_discount_pct BETWEEN 0 AND 100),
  prices_include_tax       boolean      NOT NULL DEFAULT true,     -- D34
  retailer_balance_visible boolean      NOT NULL DEFAULT true,     -- D38
  dispatch_sms_enabled     boolean      NOT NULL DEFAULT false,    -- D31, D41
  return_window_days       integer      NOT NULL DEFAULT 7
                             CONSTRAINT ck_tenant_settings_return_window CHECK (return_window_days BETWEEN 0 AND 365),
  credit_check_enabled     boolean      NOT NULL DEFAULT true,     -- D4
  sms_daily_cap_count      integer      NOT NULL DEFAULT 500
                             CONSTRAINT ck_tenant_settings_sms_cap CHECK (sms_daily_cap_count >= 0),
  order_no_prefix          text         NOT NULL DEFAULT 'SO'  CONSTRAINT ck_tenant_settings_order_prefix CHECK (order_no_prefix ~ '^[A-Z0-9]{1,6}$'),
  invoice_no_prefix        text         NOT NULL DEFAULT 'INV' CONSTRAINT ck_tenant_settings_invoice_prefix CHECK (invoice_no_prefix ~ '^[A-Z0-9]{1,6}$'),
  credit_note_no_prefix    text         NOT NULL DEFAULT 'CN'  CONSTRAINT ck_tenant_settings_cn_prefix CHECK (credit_note_no_prefix ~ '^[A-Z0-9]{1,6}$'),
  fiscal_year_start_month  smallint     NOT NULL DEFAULT 7
                             CONSTRAINT ck_tenant_settings_fy_month CHECK (fiscal_year_start_month BETWEEN 1 AND 12),
  idempotency_ttl_hours    integer      NOT NULL DEFAULT 24
                             CONSTRAINT ck_tenant_settings_idem_ttl CHECK (idempotency_ttl_hours BETWEEN 1 AND 168),
  created_at               timestamptz  NOT NULL DEFAULT now(),
  updated_at               timestamptz  NOT NULL DEFAULT now(),
  created_by               uuid,
  updated_by               uuid,
  version                  bigint       NOT NULL DEFAULT 0,
  CONSTRAINT pk_tenant_settings PRIMARY KEY (tenant_id),
  CONSTRAINT fk_tenant_settings_tenant FOREIGN KEY (tenant_id) REFERENCES core.tenants (id)
);
REVOKE DELETE, TRUNCATE ON core.tenant_settings FROM app;
CALL core.apply_tenant_rls('core.tenant_settings');
