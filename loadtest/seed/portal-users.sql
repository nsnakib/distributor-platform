-- PQ-9.01: retailer portal users for the load test (NOT EXECUTED YET; written from the schema in
-- V3__identity_users_roles_platform_admins.sql and V9__routes_retailers.sql and the DevSeeder inserts).
-- The backend's SyntheticTenantSeeder creates tenants, Owners, retailers and stock but no portal users,
-- and the API only creates them through an SMS invitation, which a load test cannot accept.
--
-- Run on a NON-PRODUCTION database as the table owner (migrator) or a superuser:
--   psql "$DATABASE_URL" -v tenant_like='synthetic-%' -v users_per_tenant=2 -f loadtest/seed/portal-users.sql
-- Phones: +88018 + <tenant number, 3 digits> + <n, 5 digits>, the same formula as portalPhone() in lib/config.js.
-- Idempotent: a phone that already exists in the tenant is skipped.
\set ON_ERROR_STOP on
\if :{?tenant_like}      \else \set tenant_like 'synthetic-%' \endif
\if :{?users_per_tenant} \else \set users_per_tenant 2 \endif
-- psql does not substitute variables inside $$ bodies: pass them through settings.
SELECT set_config('lt.tenant_like', :'tenant_like', false), set_config('lt.per_tenant', :'users_per_tenant', false) \gset

DO $seed$
DECLARE
  t record; r record; n int; phone text; uid uuid;
  per_tenant int := current_setting('lt.per_tenant')::int;
BEGIN
  IF EXISTS (SELECT 1 FROM core.tenants WHERE subdomain::text NOT LIKE 'synthetic-%' AND subdomain::text NOT LIKE 'synth-%'
             AND status = 'ACTIVE' AND subdomain::text NOT LIKE 'tenant-%' AND subdomain::text <> 'demo') THEN
    RAISE EXCEPTION 'refusing to seed: database holds tenants that look real';
  END IF;
  FOR t IN SELECT id, subdomain::text AS slug FROM core.tenants WHERE subdomain::text LIKE current_setting('lt.tenant_like') LOOP
    PERFORM set_config('app.tenant_id', t.id::text, true);
    n := 0;
    FOR r IN SELECT id FROM core.retailers WHERE tenant_id = t.id AND status = 'ACTIVE' ORDER BY code LIMIT per_tenant LOOP
      n := n + 1;
      phone := '+88018' || lpad(coalesce(substring(t.slug from '[0-9]+$'), '0')::int::text, 3, '0') || lpad(n::text, 5, '0');
      IF EXISTS (SELECT 1 FROM core.users WHERE tenant_id = t.id AND phone_e164 = phone) THEN CONTINUE; END IF;
      uid := uuidv7();
      INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
        VALUES (uid, t.id, 'RETAILER', 'PHONE_OTP', 'Load test shopkeeper ' || n, phone);
      INSERT INTO core.user_roles (tenant_id, user_id, role) VALUES (t.id, uid, 'RETAILER_USER');
      INSERT INTO core.retailer_users (tenant_id, retailer_id, user_id) VALUES (t.id, r.id, uid);
    END LOOP;
  END LOOP;
END
$seed$;
