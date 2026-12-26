-- V12 (Sprint 3; DB-3.04): receivables ledger (append-only) and per-retailer running balance (D4, D33).

CREATE TABLE core.receivable_entries (
  id             uuid        NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  tenant_id      uuid        NOT NULL,
  retailer_id    uuid        NOT NULL,
  entry_type     text        NOT NULL CONSTRAINT ck_re_entry_type CHECK (entry_type IN
                   ('OPENING_BALANCE','INVOICE','PAYMENT','CREDIT_NOTE','ADJUSTMENT')),
  amount_minor   bigint      NOT NULL,      -- signed: + increases what the retailer owes
  currency       char(3)     NOT NULL CONSTRAINT ck_re_currency CHECK (currency ~ '^[A-Z]{3}$'),
  document_no    text,
  ref_type       text        CONSTRAINT ck_re_ref_type CHECK (ref_type IN ('DELIVERY','RETURN','PAYMENT','ADJUSTMENT_REQUEST','IMPORT_JOB')),
  ref_id         uuid,
  effective_date date        NOT NULL,
  reason         text,
  actor_type     text        NOT NULL CONSTRAINT ck_re_actor_type CHECK (actor_type IN ('USER','SYSTEM')),
  actor_id       uuid,
  actor_label    text,
  approved_by    uuid,
  CONSTRAINT pk_receivable_entries PRIMARY KEY (id, created_at),
  CONSTRAINT fk_re_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id),
  CONSTRAINT ck_re_type_sign CHECK (
       (entry_type = 'OPENING_BALANCE' AND amount_minor <> 0)
    OR (entry_type = 'INVOICE'         AND amount_minor > 0 AND document_no IS NOT NULL)
    OR (entry_type = 'PAYMENT'         AND amount_minor < 0)
    OR (entry_type = 'CREDIT_NOTE'     AND amount_minor < 0 AND document_no IS NOT NULL)
    OR (entry_type = 'ADJUSTMENT'      AND amount_minor <> 0 AND reason IS NOT NULL AND approved_by IS NOT NULL)),
  CONSTRAINT ck_re_ref CHECK ((ref_type IS NULL) = (ref_id IS NULL)),
  CONSTRAINT ck_re_actor CHECK ((actor_type = 'SYSTEM' AND coalesce(actor_label LIKE 'system:%', false)) OR (actor_type = 'USER' AND actor_id IS NOT NULL))
);
CREATE INDEX ix_receivable_entries_tenant_retailer_created ON core.receivable_entries (tenant_id, retailer_id, created_at);
CREATE INDEX ix_receivable_entries_tenant_ref ON core.receivable_entries (tenant_id, ref_type, ref_id);
ALTER TABLE core.receivable_entries SET (autovacuum_vacuum_insert_scale_factor = 0.02, autovacuum_analyze_scale_factor = 0.02);
CALL core.apply_tenant_rls('core.receivable_entries');
CALL core.make_append_only('core.receivable_entries');
GRANT MAINTAIN ON core.receivable_entries TO maintenance;

-- Summary cache of the ledger; updated in the same transaction as each entry (design P3).
CREATE TABLE core.retailer_balances (
  tenant_id     uuid        NOT NULL,
  retailer_id   uuid        NOT NULL,
  balance_minor bigint      NOT NULL DEFAULT 0,      -- no sign CHECK: advances give a negative balance
  currency      char(3)     NOT NULL CONSTRAINT ck_rb_currency CHECK (currency ~ '^[A-Z]{3}$'),
  last_entry_at timestamptz,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  version       bigint      NOT NULL DEFAULT 0,
  CONSTRAINT pk_retailer_balances PRIMARY KEY (tenant_id, retailer_id),
  CONSTRAINT fk_rb_retailer FOREIGN KEY (tenant_id, retailer_id) REFERENCES core.retailers (tenant_id, id)
) WITH (fillfactor = 80);
ALTER TABLE core.retailer_balances SET (autovacuum_vacuum_scale_factor = 0.01, autovacuum_vacuum_cost_limit = 2000);
REVOKE DELETE, TRUNCATE ON core.retailer_balances FROM app;
CALL core.apply_tenant_rls('core.retailer_balances');

-- Every retailer has a balance row from the moment it exists (design 3.3). The database does it, so the
-- service never has to: a retailer insert creates its zero balance in the same transaction.
CREATE FUNCTION core.create_retailer_balance() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO core.retailer_balances (tenant_id, retailer_id, currency) VALUES (NEW.tenant_id, NEW.id, NEW.currency);
  RETURN NEW;
END $$;
CREATE TRIGGER trg_retailers_create_balance AFTER INSERT ON core.retailers
  FOR EACH ROW EXECUTE FUNCTION core.create_retailer_balance();

-- The ledger currency is fixed per retailer.
CREATE FUNCTION core.forbid_retailer_currency_change() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'retailer currency cannot change once created' USING ERRCODE = 'check_violation';
END $$;
CREATE TRIGGER trg_retailers_currency_fixed BEFORE UPDATE OF currency ON core.retailers
  FOR EACH ROW WHEN (OLD.currency IS DISTINCT FROM NEW.currency)
  EXECUTE FUNCTION core.forbid_retailer_currency_change();

-- Backfill for retailers created before this migration (expand step; none in a fresh cell).
INSERT INTO core.retailer_balances (tenant_id, retailer_id, currency)
SELECT tenant_id, id, currency FROM core.retailers
ON CONFLICT DO NOTHING;
