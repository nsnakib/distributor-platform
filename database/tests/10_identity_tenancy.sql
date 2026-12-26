-- Sprint 1 (DB-1.01 – DB-1.04): identity, sessions, settings, audit, outbox, platform roles.
\set ON_ERROR_STOP on
\set A '\'0190a000-0000-7000-8000-00000000000a\''
\set B '\'0190a000-0000-7000-8000-00000000000b\''

BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', :A, true);

SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
  VALUES (uuidv7(), test_support.tenant_a(), 'RETAILER', 'EMAIL_PASSWORD', 'x', '+8801710000099')$$, '23514',
  'retailer users must log in by phone OTP (D2)');
SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email)
  VALUES (uuidv7(), test_support.tenant_a(), 'STAFF', 'EMAIL_PASSWORD', 'x', 'nopass@a.test')$$, '23514',
  'active e-mail user needs a password hash');
SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164, password_hash)
  VALUES (uuidv7(), test_support.tenant_a(), 'STAFF', 'PHONE_OTP', 'x', '+8801710000098', 'h')$$, '23514',
  'phone-OTP user cannot have a password (D46)');
SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
  VALUES (uuidv7(), test_support.tenant_a(), 'STAFF', 'PHONE_OTP', 'x', '01710000098')$$, '23514', 'phone must be E.164');
SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, email, password_hash)
  VALUES (uuidv7(), test_support.tenant_a(), 'STAFF', 'EMAIL_PASSWORD', 'x', 'OWNER@A.TEST', 'h')$$, '23505',
  'e-mail unique per tenant, case-insensitive');
SELECT test_support.throws($$INSERT INTO core.users (id, tenant_id, user_type, login_method, display_name, phone_e164)
  VALUES (uuidv7(), test_support.tenant_a(), 'STAFF', 'PHONE_OTP', 'x', '+880171000001')$$, '23505',
  'one phone = one OTP login per tenant');
SELECT test_support.ok((SELECT count(*) FROM core.users WHERE email = 'owner@a.test') = 1, 'user lookup by e-mail works under RLS');
SELECT test_support.throws($$INSERT INTO core.user_roles (tenant_id, user_id, role)
  VALUES (test_support.tenant_a(), test_support.id(test_support.tenant_a(), 'rep'), 'SUPERUSER')$$, '23514', 'unknown role rejected');
SELECT test_support.throws($$INSERT INTO core.user_roles (tenant_id, user_id, role)
  VALUES (test_support.tenant_a(), test_support.id(test_support.tenant_b(), 'rep'), 'OWNER')$$, '23503',
  'role cannot point at another tenant''s user (composite FK)');

-- OTP challenges (D2, D46)
SELECT test_support.throws($$INSERT INTO core.otp_challenges (id, tenant_id, phone_e164, code_hash, expires_at, last_sent_at)
  VALUES (uuidv7(), test_support.tenant_a(), '+880171000003', sha256('x'::bytea), now(), now())$$, '23505',
  'at most one ACTIVE challenge per phone');
SELECT test_support.throws($$UPDATE core.otp_challenges SET attempts = 6$$, '23514', 'max 5 attempts');
SELECT test_support.throws($$UPDATE core.otp_challenges SET status = 'VERIFIED'$$, '23514', 'VERIFIED requires verified_at');
SELECT test_support.throws($$UPDATE core.otp_challenges SET status = 'LOCKED', attempts = 3$$, '23514', 'LOCKED only after the 5th failure');

-- Invitations
SELECT test_support.throws($$INSERT INTO core.invitations (id, tenant_id, login_method, phone_e164, roles, token_hash, invited_by, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'PHONE_OTP', '+8801710000077', '{RETAILER_USER}', sha256('i'::bytea),
          test_support.id(test_support.tenant_a(), 'owner'), now())$$, '23514', 'RETAILER_USER invitation needs a retailer');
SELECT test_support.throws($$INSERT INTO core.invitations (id, tenant_id, login_method, email, roles, token_hash, invited_by, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'EMAIL_PASSWORD', 'new@a.test', '{}', sha256('j'::bytea),
          test_support.id(test_support.tenant_a(), 'owner'), now())$$, '23514', 'invitation needs at least one role');
SELECT test_support.throws($$INSERT INTO core.invitations (id, tenant_id, login_method, phone_e164, retailer_id, roles, token_hash, invited_by, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'PHONE_OTP', '+880171000009', test_support.id(test_support.tenant_a(), 'ret'),
          '{RETAILER_USER}', sha256('k'::bytea), test_support.id(test_support.tenant_a(), 'owner'), now())$$, '23505',
  'one open invitation per phone');

-- Settings and tokens
SELECT test_support.throws($$UPDATE core.tenant_settings SET max_manual_discount_pct = 101$$, '23514', 'discount cap 0-100');
SELECT test_support.throws($$UPDATE core.tenant_settings SET order_no_prefix = 'so-'$$, '23514', 'document prefix format');
SELECT test_support.throws($$DELETE FROM core.tenant_settings$$, '42501', 'app cannot delete tenant settings');
SELECT test_support.throws($$UPDATE core.refresh_tokens SET revoked_at = now()$$, '23514', 'revocation needs a reason');

-- Audit log is append-only (P4) and actors are well-formed (D63)
SELECT test_support.throws($$UPDATE core.audit_log SET reason = 'x'$$, '42501', 'app cannot UPDATE audit_log');
SELECT test_support.throws($$DELETE FROM core.audit_log$$, '42501', 'app cannot DELETE audit_log');
SELECT test_support.throws($$INSERT INTO core.audit_log (id, tenant_id, actor_type, action, entity_type, entity_id)
  VALUES (uuidv7(), test_support.tenant_a(), 'SYSTEM', 'order.status_changed', 'order', uuidv7())$$, '23514',
  'SYSTEM actor needs a system:<job> label');
SELECT test_support.throws($$SELECT count(*) FROM core.platform_admins$$, '42501', 'app has no access to platform_admins');
ROLLBACK;

-- The trigger blocks changes even for the table owner.
BEGIN;
SET LOCAL ROLE migrator;
SELECT test_support.throws($$UPDATE core.audit_log SET reason = 'x'$$, '42501', 'owner UPDATE of audit_log blocked by trigger');
SELECT test_support.throws($$TRUNCATE core.audit_log$$, '42501', 'owner TRUNCATE of audit_log blocked by trigger');
ROLLBACK;

-- outbox_relay: all tenants' events, publish columns only, nothing else.
BEGIN;
SET LOCAL ROLE outbox_relay;
SELECT test_support.ok((SELECT count(DISTINCT tenant_id) FROM core.outbox_events) = 2, 'relay sees events of every tenant without a tenant context');
UPDATE core.outbox_events SET published_at = now(), attempts = attempts + 1;
SELECT test_support.throws($$UPDATE core.outbox_events SET payload = '{}'$$, '42501', 'relay cannot change payload');
SELECT test_support.throws($$DELETE FROM core.outbox_events$$, '42501', 'relay cannot delete events');
SELECT test_support.throws($$SELECT count(*) FROM core.users$$, '42501', 'relay cannot read users');
ROLLBACK;

-- platform_console: platform tables only.
BEGIN;
SET LOCAL ROLE platform_console;
INSERT INTO core.platform_admins (id, email, password_hash) VALUES (uuidv7(), 'ops@platform.test', 'h');
SELECT test_support.ok((SELECT count(*) FROM core.platform_admins) = 1, 'console manages platform_admins');
SELECT test_support.throws($$SELECT count(*) FROM core.users$$, '42501', 'console cannot read tenant users');
SELECT test_support.throws($$SELECT count(*) FROM core.orders$$, '42501', 'console cannot read orders');
ROLLBACK;

-- maintenance: no data access.
BEGIN;
SET LOCAL ROLE maintenance;
SELECT test_support.throws($$SELECT count(*) FROM core.stock_movements$$, '42501', 'maintenance cannot read ledger data');
ROLLBACK;

-- V20: tenant resolution before login (TenantDirectory) and the platform-created Owner invitation.
BEGIN;
SET LOCAL ROLE app;
SELECT test_support.ok((SELECT count(*) FROM core.tenants) = 0, 'without context app sees no tenant row');
SELECT test_support.ok((SELECT id FROM core.resolve_tenant('tenant-a')) = test_support.tenant_a(),
  'resolve_tenant maps a subdomain to its tenant without tenant context');
SELECT test_support.ok((SELECT count(*) FROM core.resolve_tenant('no-such-tenant')) = 0, 'unknown subdomain resolves to nothing');
SELECT test_support.ok((SELECT count(*) FROM core.resolve_tenant('%')) = 0, 'no pattern matching (exact subdomain only)');
ROLLBACK;
SELECT test_support.ok(NOT has_function_privilege('platform_console', 'core.resolve_tenant(text)', 'EXECUTE'),
  'resolve_tenant is granted to app only');
BEGIN;
SET LOCAL ROLE app;
SELECT set_config('app.tenant_id', test_support.tenant_a()::text, true);
INSERT INTO core.invitations (id, tenant_id, login_method, email, roles, token_hash, invited_by_platform_admin, expires_at)
VALUES (uuidv7(), test_support.tenant_a(), 'EMAIL_PASSWORD', 'new-owner@example.com', ARRAY['OWNER'], sha256('owner-invite'), uuidv7(), now() + interval '7 days');
SELECT test_support.ok(true, 'a platform admin can invite the first Owner without an inviting user');
SELECT test_support.throws($$INSERT INTO core.invitations (id, tenant_id, login_method, email, roles, token_hash, invited_by_platform_admin, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'EMAIL_PASSWORD', 'rep@example.com', ARRAY['SALES_REP'], sha256('x'), uuidv7(), now())$$,
  '23514', 'a platform admin can invite only an Owner');
SELECT test_support.throws($$INSERT INTO core.invitations (id, tenant_id, login_method, email, roles, token_hash, expires_at)
  VALUES (uuidv7(), test_support.tenant_a(), 'EMAIL_PASSWORD', 'nobody@example.com', ARRAY['OWNER'], sha256('y'), now())$$,
  '23514', 'an invitation needs an inviter');
ROLLBACK;
BEGIN;
SET LOCAL ROLE app;
SELECT test_support.ok((SELECT count(*) FROM core.list_tenants_for_jobs()) >= 2, 'jobs can list tenant ids without tenant context');
ROLLBACK;
