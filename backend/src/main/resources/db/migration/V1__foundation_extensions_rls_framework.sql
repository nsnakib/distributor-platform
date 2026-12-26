-- V1 (Sprint 0; DB-0.03, DB-0.05, DB-0.06): schema, extensions, tenant context, RLS and ledger helpers.
-- Runs as migrator. Roles and the database come from database/bootstrap (not Flyway).

CREATE SCHEMA IF NOT EXISTS core AUTHORIZATION migrator;
REVOKE ALL ON SCHEMA core FROM PUBLIC;
GRANT USAGE ON SCHEMA core TO app, outbox_relay, maintenance, platform_console;

-- Trusted extensions (installed by the database owner). pg_stat_statements is installed by the bootstrap.
CREATE EXTENSION IF NOT EXISTS citext    SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm   SCHEMA public;
CREATE EXTENSION IF NOT EXISTS btree_gin SCHEMA public;

-- Every table migrator creates in core is readable/writable by app (narrowed per table later:
-- ledgers lose UPDATE/DELETE, platform tables lose everything). RLS does the tenant filtering.
ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA core
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app;
ALTER DEFAULT PRIVILEGES FOR ROLE migrator IN SCHEMA core
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- Tenant context (database design 4.2). Unset -> NULL -> no row matches: fail closed.
CREATE OR REPLACE FUNCTION core.current_tenant_id() RETURNS uuid
  LANGUAGE sql STABLE PARALLEL SAFE
  SET search_path = pg_catalog
AS $$ SELECT nullif(current_setting('app.tenant_id', true), '')::uuid $$;
GRANT EXECUTE ON FUNCTION core.current_tenant_id() TO app, outbox_relay, platform_console;

-- RLS policy template (database design 4.3), applied by every migration that adds a tenant table.
-- FORCE is deliberately not used: migrator (owner) must see all rows for validation and tenant moves.
CREATE OR REPLACE PROCEDURE core.apply_tenant_rls(p_table regclass)
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', p_table);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s AS PERMISSIVE FOR ALL TO app '
    'USING (tenant_id = (SELECT core.current_tenant_id())) '
    'WITH CHECK (tenant_id = (SELECT core.current_tenant_id()))', p_table);
END $$;
REVOKE EXECUTE ON PROCEDURE core.apply_tenant_rls(regclass) FROM PUBLIC;

-- Append-only ledgers (database design P4, 5.1, 9.3). UPDATE, DELETE and TRUNCATE raise for
-- everyone; the only exception is the tenant purge run by migrator for one named tenant.
CREATE OR REPLACE FUNCTION core.forbid_ledger_mutation() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_user = 'migrator'
     AND nullif(current_setting('app.purge_tenant', true), '') IS NOT NULL
     AND OLD.tenant_id::text = current_setting('app.purge_tenant', true) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'ledger % is append-only', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END $$;

-- Ledger tables are registered here by make_append_only; the afterMigrate check and the grant test read this list.
CREATE TABLE core.ledger_tables (
  table_name text NOT NULL CONSTRAINT pk_ledger_tables PRIMARY KEY
);
REVOKE ALL ON core.ledger_tables FROM app;
GRANT SELECT ON core.ledger_tables TO app;

CREATE OR REPLACE PROCEDURE core.make_append_only(p_table regclass)
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
DECLARE
  t text := (SELECT relname FROM pg_class WHERE oid = p_table);
BEGIN
  EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %s '
                 'FOR EACH ROW EXECUTE FUNCTION core.forbid_ledger_mutation()', 'trg_' || t || '_append_only', p_table);
  EXECUTE format('CREATE TRIGGER %I BEFORE TRUNCATE ON %s '
                 'FOR EACH STATEMENT EXECUTE FUNCTION core.forbid_ledger_mutation()', 'trg_' || t || '_no_truncate', p_table);
  EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON %s FROM app', p_table);
  INSERT INTO core.ledger_tables (table_name) VALUES (t) ON CONFLICT DO NOTHING;
END $$;
REVOKE EXECUTE ON PROCEDURE core.make_append_only(regclass) FROM PUBLIC;

