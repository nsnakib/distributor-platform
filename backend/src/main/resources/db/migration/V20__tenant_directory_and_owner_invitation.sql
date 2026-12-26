-- V20 (Sprint 0–1; BE-0.04, BE-1.06): tenant resolution before login, and the first Owner's invitation.

-- 1. TenantDirectory (single-cell implementation). Before any tenant context exists the API must map the
--    request host's subdomain to a tenant. RLS (tenant_self) hides every tenant row from app while
--    app.tenant_id is unset, so this narrow SECURITY DEFINER function returns only routing fields for one
--    exact subdomain. Subdomains are public (they are DNS names), so this leaks nothing new.
CREATE FUNCTION core.resolve_tenant(p_subdomain text)
RETURNS TABLE (id uuid, subdomain text, name text, status text, cell_id text, time_zone text,
               default_currency char(3), locale text, writes_frozen_until timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT t.id, t.subdomain::text, t.name, t.status, t.cell_id, t.time_zone, t.default_currency, t.locale, t.writes_frozen_until
    FROM core.tenants t
   WHERE t.subdomain = p_subdomain::public.citext
$$;
REVOKE ALL ON FUNCTION core.resolve_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.resolve_tenant(text) TO app;

-- 2. A new tenant has no users, so the first Owner's invitation (created by a platform admin, BE-1.06)
--    has no inviting user. invited_by may be NULL only for that case; the platform admin is recorded
--    in invited_by_platform_admin (no FK: platform_admins is outside tenant data) and in the audit log.
ALTER TABLE core.invitations ALTER COLUMN invited_by DROP NOT NULL;
ALTER TABLE core.invitations ADD COLUMN invited_by_platform_admin uuid;
ALTER TABLE core.invitations ADD CONSTRAINT ck_invitations_inviter CHECK (
  (invited_by IS NOT NULL AND invited_by_platform_admin IS NULL)
  OR (invited_by IS NULL AND invited_by_platform_admin IS NOT NULL AND roles = ARRAY['OWNER']::text[]));

-- 3. TenantJobRunner (BE-1.07) iterates tenants without a tenant context; this returns ids only.
CREATE FUNCTION core.list_tenants_for_jobs()
RETURNS TABLE (id uuid, subdomain text, status text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$ SELECT t.id, t.subdomain::text, t.status FROM core.tenants t WHERE t.status IN ('ACTIVE','SUSPENDED') ORDER BY t.id $$;
REVOKE ALL ON FUNCTION core.list_tenants_for_jobs() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION core.list_tenants_for_jobs() TO app;

-- 4. The invitee's name, shown on the accept screen and used as the new user's display name.
ALTER TABLE core.invitations ADD COLUMN display_name text
  CONSTRAINT ck_invitations_display_name CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 200);

-- 5. POST /platform/tenants requires an Idempotency-Key, but idempotency_keys rows belong to a tenant user.
--    The key and a hash of the request are kept on the tenant row instead (replay or 422 on reuse).
ALTER TABLE core.tenants ADD COLUMN provisioning_key text
  CONSTRAINT ck_tenants_provisioning_key CHECK (provisioning_key IS NULL OR char_length(provisioning_key) BETWEEN 1 AND 100);
ALTER TABLE core.tenants ADD COLUMN provisioning_request_hash bytea
  CONSTRAINT ck_tenants_provisioning_hash CHECK (provisioning_request_hash IS NULL OR octet_length(provisioning_request_hash) = 32);
CREATE UNIQUE INDEX uq_tenants_provisioning_key ON core.tenants (provisioning_key) WHERE provisioning_key IS NOT NULL;
