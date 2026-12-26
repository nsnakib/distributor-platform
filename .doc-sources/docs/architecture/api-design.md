| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Engineering Lead (Backend) |
| **Version** | 1.1 |
| **Last updated** | 2026-12-15 |

# API Design

**Change log.** 1.0 (2026-12-15): first approved version (D1–D20, Addendum A D21–D38). 1.1 (2026-12-15): Addendum B (D39–D52) and Addendum C (D53–D60) applied: staff phone OTP, `CREDIT_LIMIT`/`DISCOUNT_CAP`/`POSSIBLE_DUPLICATE` hold reasons, sole-Owner self-approval, free-goods reduction warning, receivable adjustment requests, export jobs, stock counts, warehouse scoping, `COLLECT` delivery action; this document is now the catalogue of record for permissions and error codes (D52).

This document defines the public HTTP contract of the platform for the MVP: hosts, authentication, authorization, common conventions, the endpoint catalogue, worked examples and the error code catalogue. It implements the decisions in [`docs/reviews/2026-12-15-cto-review-resolution.md`](../reviews/2026-12-15-cto-review-resolution.md) (D1–D20). Where this document and that record disagree, the record wins and this document must be corrected.

Related documents: [Database design](database-design.md), [System architecture](system-architecture.md), [Engineering standards](../engineering/engineering-standards.md), [UX screen inventory](../design/ux-screen-inventory.md).

---

## 1. Overview

### 1.1 Consumers

| Client | Host | Users | Notes |
|---|---|---|---|
| Staff web app (React) | `{tenant}.app.example.com` | Owner, Sales rep, Warehouse staff/manager, Delivery staff, Accountant | Delivery pages are an offline-capable PWA (D9) |
| Retailer portal (React, PWA) | `{tenant}.shop.example.com` | Retailer users | Phone + OTP login (D2) |
| Platform console | `console.example.com` (control plane) | Platform admins | Not tenant-scoped |
| Android app (post-MVP) | Same tenant hosts | Staff and retailers | Uses the same `/api/v1`; see 3.9 |

### 1.2 Principles

1. **Contract first.** The OpenAPI 3.1 document is the source of truth. Code, clients and tests follow the spec, not the other way round.
2. **One API, two audiences.** Staff and retailer clients call the same backend. Retailer-scoped endpoints live under `/api/v1/portal/*` and only accept portal tokens; staff endpoints reject portal tokens.
3. **Tenant from the host, never from the body.** The tenant is resolved from the request host subdomain. No request body or query parameter can name a tenant.
4. **Resources mirror the domain.** Resource names map to the canonical tables (see 6.1) and states map to the canonical state machines. Non-CRUD transitions are `POST` action sub-resources (`POST /orders/{id}/approve`).
5. **Safe to retry.** Every retryable `POST` accepts an `Idempotency-Key`; every update is guarded by `If-Match`.
6. **Stable machine-readable errors.** RFC 9457 Problem Details with a stable `code`; human text is localised and may change.
7. **Additive evolution.** Within `v1` we only add: optional request fields, response fields, endpoints and enum values (clients must tolerate unknown enum values and fields).

### 1.3 API-first workflow

```mermaid
sequenceDiagram
    autonumber
    participant Dev as Engineer
    participant PR as Pull request
    participant CI as CI pipeline
    participant FE as Frontend repo/packages
    Dev->>PR: Change openapi/api-v1.yaml (and implementation)
    PR->>CI: Lint spec (Spectral ruleset)
    CI->>CI: openapi-diff against main (breaking-change gate)
    CI->>CI: Contract tests (springdoc output equals committed spec)
    PR->>PR: Spec review (1 approval, 2 for auth/tenancy/stock/receivables per D11)
    PR->>FE: Merge publishes spec artifact
    FE->>FE: orval generates typed client and TanStack Query hooks
```

- The committed spec lives at `backend/src/main/resources/openapi/api-v1.yaml`. springdoc generates the runtime spec; a CI test fails if they diverge.
- **Spectral rules** enforce this document: kebab-case plural paths, camelCase properties, `operationId` present, every operation declares its permission in `x-permission` and idempotency in `x-idempotency` (`required` / `optional` / `none`), every error response references `ProblemDetails`.
- **openapi-diff** runs against `main`. A breaking change fails the build unless the PR carries the label `api-breaking-approved` (Engineering Lead only) and targets a new major version.
- **orval** generates the TypeScript client for both web apps; hand-written fetch calls to `/api/v1` are not allowed (lint rule).

### 1.4 Versioning and deprecation

- Major version in the path: `/api/v1`. A new major (`/api/v2`) is introduced only for unavoidable breaking changes and runs side by side with the old one.
- Breaking changes include: removing or renaming a field, endpoint or enum value; making an optional input required; changing a type, format or the meaning of a status code or error `code`; tightening validation on existing inputs.
- Deprecated operations stay functional and respond with:
  - `Deprecation: @1788220800` (RFC 9745, Unix time when deprecation took effect)
  - `Sunset: Sat, 01 Jan 2028 00:00:00 GMT` (RFC 8594)
  - `Link: <https://docs.example.com/api/deprecations#orders-search>; rel="deprecation"`
- Minimum sunset period: **90 days** while all clients are web apps we deploy; **180 days** once the Android app ships (old app versions stay installed). Usage of deprecated operations is tracked per client (`X-Client: staff-web/1.4.2`) before removal.
- `GET /api/v1/meta/version` returns build version, commit, API version and the minimum supported Android app version (post-MVP).

---

## 2. Hosts and tenancy

### 2.1 Hosts

| Host | Purpose | API base |
|---|---|---|
| `{tenant}.app.example.com` | Staff web app and its API | `https://{tenant}.app.example.com/api/v1` |
| `{tenant}.shop.example.com` | Retailer portal and its API | `https://{tenant}.shop.example.com/api/v1` (portal endpoints under `/api/v1/portal/*`) |
| `console.example.com` | Platform admin console (global control plane) | `https://console.example.com/api/v1/platform` |

- Both tenant hosts serve the SPA and the API on the **same origin**: no CORS for first-party clients, and host-only cookies work (D12).
- The global edge resolves `{tenant}` through the tenant directory and forwards to the tenant's home cell. The API re-resolves the slug from `Host` (the edge sets `X-Forwarded-Host`; only the edge is trusted to set it) and sets the tenant context (`SET LOCAL app.tenant_id`) for the transaction.
- Unknown slug: `404 TENANT_NOT_FOUND`. Suspended tenant: `403 TENANT_SUSPENDED` (login and all endpoints).
- `{tenant}` slug: `^[a-z][a-z0-9-]{2,30}$`, unique globally, immutable after creation.

### 2.2 Which endpoints exist on which host

| Path prefix | `*.app` host | `*.shop` host | Token audience |
|---|---|---|---|
| `/api/v1/auth/*` (login, staff OTP, refresh, logout, password, invitations) | Yes | refresh and logout only | `staff` / `portal` |
| `/api/v1/portal/auth/otp/*` | No (404) | Yes | none (anonymous) |
| `/api/v1/portal/*` (everything else) | No (404) | Yes | `portal` |
| `/api/v1/*` (staff resources) | Yes | No (404) | `staff` |
| `/api/v1/meta/version` | Yes | Yes | none |
| `/api/v1/platform/*` | No | No | `platform` on `console.example.com` only |

### 2.3 Tenant binding rules

1. Access tokens carry `tid` (tenant id) and `cell`. A token whose `tid` differs from the host's tenant is rejected with `401 TENANT_MISMATCH`; a token issued by another cell fails signature/issuer validation (`401 AUTH_TOKEN_INVALID`).
2. Refresh tokens are bound to user, tenant and cell (D12); a refresh presented on another tenant's host is rejected with `401 TENANT_MISMATCH` and the token family is revoked.
3. A record id that belongs to another tenant (or that a portal user's retailer does not own) returns **`404 NOT_FOUND`**, identical to a non-existent id. RLS guarantees this even if application checks fail.
4. Request bodies never contain `tenantId`. If a client sends one it is rejected by schema validation (`additionalProperties: false`) with `400 VALIDATION_FAILED`.

---

## 3. Authentication and sessions

### 3.1 Summary

| Audience | Credential | Endpoint(s) | Notes |
|---|---|---|---|
| Staff | Email + password (Argon2id) | `POST /auth/login` | Lockout after repeated failures |
| Staff without email (D46) | Phone (E.164) + 6-digit SMS OTP | `POST /auth/otp/request`, `POST /auth/otp/verify` | Login method chosen per user at invitation (`EMAIL_PASSWORD` or `PHONE_OTP`); typical for drivers and warehouse staff; same OTP service and limits as D2 |
| Retailer user | Phone (E.164) + 6-digit SMS OTP | `POST /portal/auth/otp/request`, `POST /portal/auth/otp/verify` | No password (D2) |
| Platform admin | Email + password + TOTP | `POST /platform/auth/login` on control-plane host | Separate signing keys and audience |

All three return a short-lived **access token** in the JSON body (held in memory only, sent as `Authorization: Bearer`) and set a **refresh token** cookie plus a **CSRF** cookie (D12).

### 3.2 Cookies

| Cookie | Attributes | Content |
|---|---|---|
| `__Host-rt` | `Path=/; Secure; HttpOnly; SameSite=Strict`; no `Domain` | Opaque refresh token (256-bit random); server stores only its SHA-256 hash in `refresh_tokens` |
| `__Host-csrf` | `Path=/; Secure; SameSite=Strict`; **not** HttpOnly; no `Domain` | Random 128-bit token; the SPA reads it and echoes it in `X-CSRF-Token` |

Because cookies are host-only, `acme.app.example.com`, `acme.shop.example.com` and `bolt.app.example.com` each hold separate, unshareable sessions.

### 3.3 CSRF and Origin rules

- Requests that authenticate **by cookie** (`POST /auth/refresh`, `POST /auth/logout`) must send `X-CSRF-Token` equal to the `__Host-csrf` cookie (constant-time compare) — else `403 CSRF_TOKEN_INVALID`.
- **Every** state-changing request (`POST`, `PUT`, `PATCH`, `DELETE`) from a browser must carry an `Origin` header equal to the tenant's own origin (`https://{tenant}.app.example.com` or `https://{tenant}.shop.example.com`) — else `403 ORIGIN_NOT_ALLOWED`. Requests without `Origin` are allowed only with a bearer token and no cookies (native clients, see 3.9).
- Bearer-authenticated requests do not need the CSRF header: the bearer token is not ambient. The SPA sends it anyway on all mutations (harmless, simplifies the client).

### 3.4 Tokens

**Access token**: JWT, `ES256`, signed by the home cell; public keys at `/.well-known/jwks.json` on each tenant host (cell key set). Platform tokens use a separate key set on the control plane.

| Claim | Example | Meaning |
|---|---|---|
| `iss` | `https://cell-aps1-c1.example.com` | Issuing cell (D-architecture: tokens name their cell) |
| `aud` | `staff` / `portal` / `platform` | Which API surface accepts the token |
| `sub` | `0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60` | `users.id` (or `platform_admins.id`) |
| `tid` | `0193e0a1-...` | Tenant id (absent for `platform`) |
| `tsl` | `acme` | Tenant slug, compared with the host |
| `cell` | `aps1-c1` | Home cell |
| `roles` | `["SALES_REP"]` | Role codes from `user_roles` (permissions are resolved server-side) |
| `rid` | `0193e0b7-...` | Retailer id (portal tokens only) |
| `sid` | `0193e0c0-...` | Session (refresh token family) id; revoking it invalidates the access token at next check |
| `amr` | `["pwd"]`, `["otp"]`, `["pwd","otp"]` | Authentication methods |
| `iat`, `exp`, `jti` | | Standard |

Role or status changes take effect at the next refresh; deactivation and "revoke all sessions" add `sid` to a revocation set (checked per request, cached 30 s), so the effect is at most 30 s late.

**Lifetimes**

| Token | Staff | Retailer | Platform admin |
|---|---|---|---|
| Access token | 10 min | 10 min | 5 min |
| Refresh token (idle / absolute) | 24 h / 14 days | 30 days / 90 days | 30 min / 8 h |
| OTP code | — | 5 min, 5 attempts, resend after 60 s | — |
| Invitation token | 7 days, single use | 7 days, single use (sent by SMS) | — |
| Password reset token | 30 min, single use | — | 30 min |

Refresh tokens **rotate** on every use. Presenting an already-rotated token is treated as theft: the whole family (`sid`) is revoked and `401 AUTH_REFRESH_REUSED` is returned. A grace window of 10 s returns the same successor for concurrent refreshes from two tabs.

### 3.5 Staff login

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser (acme.app)
    participant API as API (cell)
    participant DB as PostgreSQL
    B->>API: POST /api/v1/auth/login {email, password} + Origin
    API->>API: Resolve tenant from Host, check Origin, rate limit (IP, account)
    API->>DB: Find user by (tenant, email), status ACTIVE
    API->>API: Verify Argon2id hash (dummy hash if user not found)
    alt invalid
        API-->>B: 401 AUTH_INVALID_CREDENTIALS (same for unknown email)
    else locked
        API-->>B: 423 AUTH_ACCOUNT_LOCKED + Retry-After
    else ok
        API->>DB: Insert refresh_tokens (hash, user, tenant, cell, family)
        API-->>B: 200 {accessToken, expiresIn, user} + Set-Cookie __Host-rt, __Host-csrf
        B->>B: Keep access token in memory only
    end
```

Lockout: 10 failed attempts per account within 15 min locks the account for 15 min; 30 failures per IP per 15 min returns `429`. Every login success/failure is audited.

### 3.6 Retailer OTP request and verify

```mermaid
sequenceDiagram
    autonumber
    participant P as Phone browser (acme.shop)
    participant API as API (cell)
    participant DB as PostgreSQL
    participant SMS as SMS adapter (local gateway, fallback intl.)
    P->>API: POST /api/v1/portal/auth/otp/request {phone}
    API->>API: Normalise E.164, rate limits (phone, IP, tenant), SMS spend cap
    API->>DB: Find active retailer user by (tenant, phone)
    opt user exists
        API->>DB: Insert otp_challenges (code hash, expiresAt +5 min, attempts 0)
        API->>SMS: Send "Your acme code is 482913"
    end
    API-->>P: 202 {challengeId, expiresAt, resendAvailableAt} (same response if phone unknown)
    P->>API: POST /api/v1/portal/auth/otp/verify {challengeId, code}
    API->>DB: Load challenge, check expiry and attempts, compare hash
    alt wrong code
        API-->>P: 401 OTP_INVALID {attemptsRemaining}
    else expired or attempts exhausted
        API-->>P: 410 OTP_EXPIRED or 429 OTP_TOO_MANY_ATTEMPTS
    else ok
        API->>DB: Mark challenge used, insert refresh_tokens
        API-->>P: 200 {accessToken, user, retailer} + Set-Cookie __Host-rt, __Host-csrf
    end
```

Limits (D2): per phone 3 requests / 15 min and 10 / day; per IP 20 / hour; per tenant a daily SMS spend cap from `tenant_settings` (`429 OTP_DAILY_CAP_REACHED` when 100% is reached, see D51 below). Resend before 60 s: `429 OTP_RESEND_TOO_SOON` with `Retry-After`.

### 3.7 Refresh and logout

```mermaid
sequenceDiagram
    autonumber
    participant B as Browser
    participant API as API (cell)
    participant DB as PostgreSQL
    Note over B: Access token expired, 401 AUTH_TOKEN_EXPIRED, or page reload
    B->>API: POST /api/v1/auth/refresh, Cookie __Host-rt and __Host-csrf, X-CSRF-Token, Origin
    API->>API: Check Origin = tenant origin, X-CSRF-Token = csrf cookie
    API->>DB: Find refresh token by hash
    API->>API: Check tenant = host tenant, cell = this cell, not expired, not rotated
    alt reused (already rotated)
        API->>DB: Revoke whole family (sid)
        API-->>B: 401 AUTH_REFRESH_REUSED + clear cookies
    else valid
        API->>DB: Rotate: mark old used, insert successor
        API-->>B: 200 {accessToken, expiresIn} + new __Host-rt and __Host-csrf
    end
    B->>API: POST /api/v1/auth/logout, cookies + X-CSRF-Token
    API->>DB: Revoke family (sid)
    API-->>B: 204 + expire __Host-rt and __Host-csrf
```

Staff OTP login (D46) follows the same sequence as 3.6 on the staff host (`/api/v1/auth/otp/request` and `/verify`), matching active staff users whose `loginMethod` is `PHONE_OTP`; a user has exactly one login method, so an email+password user cannot log in by OTP and vice versa (`401 AUTH_INVALID_CREDENTIALS`, no hint).

**SMS cap priority (D51).** At 90% of the tenant's daily SMS cap, dispatch SMS stop; one-time codes continue up to 100%, then OTP requests fail with `429 OTP_DAILY_CAP_REACHED` and the Owner and platform team are alerted.

The SPA refreshes proactively 60 s before `exp` and serialises refreshes across tabs with a `BroadcastChannel` lock. `POST /auth/logout-all` revokes every session of the current user.

### 3.8 Invitation accept and password reset

```mermaid
sequenceDiagram
    autonumber
    participant O as Owner (acme.app)
    participant API as API
    participant M as Email/SMS
    participant U as Invitee browser
    O->>API: POST /api/v1/invitations {email, roles} (users.manage)
    API->>API: Insert invitations (token hash, expires 7 days)
    API->>M: Email link to /invite with token in URL fragment
    API-->>O: 201 invitation (status PENDING)
    U->>API: GET /api/v1/auth/invitations/preview?token=... (no auth)
    API-->>U: 200 {email, tenantName, roles} or 410 INVITATION_EXPIRED
    U->>API: POST /api/v1/auth/invitations/accept {token, name, password}
    API->>API: Validate token (single use), password policy
    API->>API: Create users + user_roles, mark invitation ACCEPTED
    API-->>U: 200 {accessToken, user} + Set-Cookie __Host-rt, __Host-csrf
```

```mermaid
sequenceDiagram
    autonumber
    participant U as Staff browser
    participant API as API
    participant M as Email
    U->>API: POST /api/v1/auth/password-reset/request {email}
    API->>API: Rate limit, find user (silent if unknown)
    API->>M: Email link with single-use token (30 min)
    API-->>U: 202 (always, no enumeration)
    U->>API: POST /api/v1/auth/password-reset/confirm {token, newPassword}
    API->>API: Verify token hash, policy, mark used
    API->>API: Update hash, revoke all refresh tokens of the user
    API-->>U: 204 (user logs in again)
```

Tokens travel in the URL **fragment**, not the query string, so they never reach access logs; the SPA posts them in the body. Password policy: minimum 10 characters, checked against a breached-password list; no composition rules. Retailer invitations (`POST /retailers/{id}/users`) and staff invitations with `loginMethod: PHONE_OTP` send an SMS link to the tenant host (the subdomain is shown on the login screen for bookmarking, D50); acceptance is `POST /auth/invitations/accept {token, name}` followed by a first OTP login. Password reset does not apply to `PHONE_OTP` users.

### 3.9 Native clients (post-MVP outline)

The Android app cannot use host-only cookies. It will use `POST /api/v1/auth/token` (refresh token in the body, stored in Android Keystore, no CSRF, no `Origin`), with the same rotation and tenant binding. Not built in the MVP; listed so that cookie-only assumptions are not baked into services.

### 3.10 Authentication errors

| Code | Status | When |
|---|---|---|
| `AUTH_REQUIRED` | 401 | No bearer token |
| `AUTH_TOKEN_EXPIRED` | 401 | Access token expired (client should refresh) |
| `AUTH_TOKEN_INVALID` | 401 | Bad signature, issuer, audience or revoked session |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong email or password |
| `AUTH_ACCOUNT_LOCKED` | 423 | Temporary lockout |
| `AUTH_ACCOUNT_DISABLED` | 403 | User deactivated |
| `AUTH_REFRESH_INVALID` | 401 | Missing, expired or unknown refresh token |
| `AUTH_REFRESH_REUSED` | 401 | Rotated refresh token presented again |
| `TENANT_MISMATCH` | 401 | Token or refresh token tenant differs from host |
| `CSRF_TOKEN_INVALID` | 403 | Missing or wrong `X-CSRF-Token` |
| `ORIGIN_NOT_ALLOWED` | 403 | `Origin` is not the tenant's origin |
| `OTP_*`, `INVITATION_*`, `PASSWORD_*` | | See section 8 |

---

## 4. Authorization

### 4.1 Model

- Roles are assigned per user in `user_roles`; a user may hold several roles. Permissions are a fixed role → permission map in code (`Permissions.java`), exposed read-only at `GET /api/v1/roles`.
- Every application service method has `@PreAuthorize("hasPermission('<name>')")`; the OpenAPI operation declares the same name in `x-permission`.
- **Data scopes** narrow what a permission covers:
  - Sales rep: retailers on routes assigned to them (`route_assignments`), and orders/returns/payments of those retailers.
  - Delivery staff: trips where they are the driver, and the deliveries on those trips.
  - Warehouse staff and Warehouse managers: only warehouses assigned to them in `user_warehouses` (D60) — stock, receipts, adjustments, counts, pick tasks, trips and check-ins of those warehouses; warehouse staff see pick tasks assigned to them or unassigned. Owners see all warehouses.
  - Retailer user: only their own retailer (`rid` claim); enforced in the `/portal` layer and by RLS-backed queries.
- Out-of-scope records return **404**, never 403 (no existence leak). 403 `PERMISSION_DENIED` is returned only when the caller lacks the permission for the operation as a whole.
- Separation of duties: a stock adjustment cannot be approved by its requester (`422 ADJUSTMENT_SELF_APPROVAL`); the same applies to receivable adjustments (`422 RECEIVABLE_ADJUSTMENT_SELF_APPROVAL`). **Exception (D45):** if the Owner is the only active user holding the approving permission, the Owner may approve their own request; the response carries `"selfApproved": true`, the audit entry is flagged `SELF_APPROVED`, and it appears in the weekly owner report. An `ON_HOLD` order cannot be approved by its creator unless the approver is an Owner (`422 ORDER_SELF_APPROVAL`, D35).

### 4.2 Roles

| Code | Role |
|---|---|
| `OWNER` | Owner/Admin |
| `SALES_REP` | Sales representative |
| `WAREHOUSE_STAFF` | Warehouse staff |
| `WAREHOUSE_MANAGER` | Warehouse manager |
| `DELIVERY_STAFF` | Delivery staff |
| `ACCOUNTANT` | Accountant |
| `ORDER_APPROVER` | Add-on role giving `orders.approve` to a sales rep (D53); permissions come only from roles |
| `RETAILER_USER` | Retailer user (portal audience only) |
| `PLATFORM_ADMIN` | Control plane only, stored in `platform_admins` |

### 4.3 Permission → role map

The Owner holds **every** permission in this table (separation-of-duties rules such as D35 and D45 still apply). O = Owner, SR = Sales rep, WS = Warehouse staff, WM = Warehouse manager, DS = Delivery staff, AC = Accountant, AP = Order approver (add-on). "s" = scoped (4.1).


| Permission | O | SR | WS | WM | DS | AC | AP |
|---|---|---|---|---|---|---|---|
| `users.read` | ✓ | | | ✓ | | | |
| `users.manage` (invite, edit, roles, deactivate) | ✓ | | | | | | |
| `settings.read` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `settings.manage` | ✓ | | | | | | |
| `catalogue.read` (categories, products, units) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | |
| `catalogue.manage` | ✓ | | | | | | |
| `warehouses.read` / `warehouses.manage` | ✓/✓ | ✓/ | ✓/ | ✓/✓ | ✓/ | ✓/ | |
| `routes.read` / `routes.manage` | ✓/✓ | s/ | | ✓/ | ✓/ | ✓/ | |
| `retailers.read` | ✓ | s | | ✓ | s | ✓ | |
| `retailers.manage` (create, edit, retailer users) | ✓ | s | | | | | |
| `retailers.credit.manage` (credit limit, price list) | ✓ | | | | | ✓ | |
| `pricing.read` / `pricing.manage` (price lists, discount rules) | ✓/✓ | ✓/ | | | | ✓/ | |
| `imports.catalogue` (categories, products, retailers, routes, price lists) | ✓ | | | | | | |
| `imports.opening-stock` | ✓ | | | ✓ | | | |
| `imports.opening-balances` | ✓ | | | | | ✓ | |
| `orders.read` | ✓ | s | ✓ | ✓ | s | ✓ | |
| `orders.create` (create, edit, submit, cancel own pre-acceptance) | ✓ | s | | | | | |
| `orders.approve` (approve/reject `ON_HOLD`/`SUBMITTED`, cancel any pre-acceptance; not own orders except Owner, D35) | ✓ | | | | | | ✓ |
| `orders.cancel.accepted` (`ACCEPTED`, `DELIVERY_FAILED` → `CANCELLED`) | ✓ | | | ✓ | | | |
| `orders.cancel.fulfilment` (`PICKING`, `PACKED` → `CANCELLED`) | ✓ | | | ✓ | | | |
| `orders.reschedule` (`DELIVERY_FAILED` → `PACKED`) | ✓ | | | ✓ | | | |
| `stock.read` (balances, movements) | ✓ | ✓ | ✓ | ✓ | | ✓ | |
| `stock.receive` | ✓ | | ✓ | ✓ | | | |
| `stock.adjust.request` (incl. cycle counts, D30) | ✓ | | ✓ | ✓ | | | |
| `stock.adjust.approve` | ✓ | | | ✓ | | | |
| `picking.perform` (start, pick, complete) | ✓ | | ✓ | ✓ | | | |
| `picking.assign` | ✓ | | | ✓ | | | |
| `trips.read` | ✓ | | ✓ | ✓ | s | | |
| `trips.manage` (create, assign, dispatch, check-in) | ✓ | | | ✓ | | | |
| `deliveries.perform` (confirm, fail, return, sync, mark trip returned) | ✓ | | | ✓ | s | | |
| `returns.request` | ✓ | s | | ✓ | s | | |
| `returns.approve` / `returns.receive` (D27, D39) | ✓/✓ | | | ✓/✓ | | | |
| `receivables.read` (entries, balances, statements) | ✓ | s | | | | ✓ | |
| `payments.record` / `payments.verify` | ✓/✓ | | | | | ✓/✓ | |
| `payments.collect` (field cash/cheque, D32) | ✓ | s | | | s | | |
| `receivables.adjust` (request) | ✓ | | | | | ✓ | |
| `receivables.adjust.approve` | ✓ | | | | | | |
| `discrepancies.read` / `discrepancies.resolve` | ✓/✓ | | ✓/ | ✓/✓ | | ✓/ | |
| `audit.read` | ✓ | | | ✓ | | ✓ | |
| `dashboard.read` | ✓ | | | ✓ | | ✓ | |

Portal permissions (granted only to `RETAILER_USER`, always scoped to `rid`): `portal.catalogue.read`, `portal.cart.manage`, `portal.orders.create`, `portal.orders.read`, `portal.payments.submit`, `portal.returns.request`, `portal.account.read`. Platform: `platform.tenants.read`, `platform.tenants.manage`.

Notifications and `GET /me` require only authentication.

**Catalogue of record (D52).** Sections 4.3 and this paragraph list every permission name; section 8 lists every error and warning code. PRD and UX documents reference these names and must not define their own. A new permission or code is added here first, in the same pull request as the code.

---

## 5. Common conventions

### 5.1 Request and response basics

- JSON only: `Content-Type: application/json; charset=utf-8`; errors use `application/problem+json`. Imports use `multipart/form-data`; error reports and exports return `text/csv`.
- Field names camelCase; enum values `UPPER_SNAKE_CASE`; ids are UUIDv7 strings; human numbers are separate fields (`orderNo`, `invoiceNo`).
- Unknown request properties are rejected (`400 VALIDATION_FAILED`); clients must ignore unknown response properties.
- `null` vs absent: in `PATCH` (JSON Merge Patch, `application/merge-patch+json`), absent = unchanged, `null` = clear (only for nullable fields).
- Every response carries `X-Request-Id` (echoed if the client sent a valid one, else generated) and W3C `traceparent`. Error bodies include the same `requestId`.
- Maximum JSON body 1 MB; CSV upload 10 MB.
- Create returns `201` with `Location` and the full resource; actions return `200` with the updated resource; deletes (rare, only for unreferenced records such as cart items) return `204`. Referenced records are archived (`POST /{id}/archive`, `POST /{id}/restore`), never deleted.

### 5.2 Status codes

| Code | Use |
|---|---|
| 200 | Read, update, action |
| 201 | Created (with `Location`) |
| 202 | Accepted async job (with `Location` of job) or anti-enumeration acknowledgements (OTP, password reset) |
| 204 | No content (logout, delete) |
| 400 | Malformed request or field validation (`VALIDATION_FAILED`, `INVALID_CURSOR`, `INVALID_SORT_FIELD`) |
| 401 | Not authenticated or token invalid |
| 403 | Authenticated but lacks permission; CSRF/Origin failure; tenant suspended |
| 404 | Not found **or** belongs to another tenant/retailer/scope |
| 409 | Conflict with current state (`ORDER_INVALID_TRANSITION`, duplicate unique value, idempotent request in progress) |
| 410 | Expired single-use token (OTP, invitation, reset) |
| 412 | `If-Match` does not match current version (`VERSION_CONFLICT`) |
| 413 | Payload too large |
| 415 | Unsupported media type |
| 422 | Valid request that breaks a business rule (`STOCK_INSUFFICIENT`, `IDEMPOTENCY_KEY_REUSED`, ...) |
| 423 | Account locked |
| 428 | `If-Match` required but missing (`PRECONDITION_REQUIRED`) |
| 429 | Rate limited (`Retry-After`) |
| 500 / 503 | Unexpected error / dependency or maintenance (`Retry-After` when known) |

### 5.3 Pagination

All list endpoints are cursor-paginated.

```http
GET /api/v1/orders?status=ON_HOLD,SUBMITTED&sort=-createdAt&limit=50
```

```json
{
  "items": [ { "id": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a", "orderNo": "SO-000123", "status": "ON_HOLD" } ],
  "nextCursor": "eyJrIjpbIjIwMjYtMTItMTVUMDk6MzA6MDBaIiwiMDE5M2UwZDIiXSwiaCI6IjRmYTEifQ"
}
```

- `limit`: default 50, maximum 200 (`400 VALIDATION_FAILED` above).
- `cursor`: opaque base64url token encoding the sort key of the last item and a hash of the filters and sort. Reusing it with different filters or sort returns `400 INVALID_CURSOR`. Cursors stay valid for 24 h.
- `nextCursor` is `null` on the last page. No total counts on lists (expensive under RLS); dashboards provide counts.
- Keyset pagination always appends `id` as a tie-breaker, so pages are stable under concurrent inserts.

### 5.4 Filtering

| Pattern | Example | Meaning |
|---|---|---|
| Equality | `?retailerId=0193...` | Exact match |
| Multi-value | `?status=ACCEPTED,PICKING` | Any of (comma-separated) |
| Range | `?createdFrom=2026-12-01T00:00:00Z&createdTo=2026-12-15T00:00:00Z` | Half-open `[from, to)` |
| Local date range | `?tripDateFrom=2026-12-15&tripDateTo=2026-12-16` | Business dates in tenant time zone |
| Text search | `?q=mango` | Prefix/trigram search on documented fields (name, sku, barcode, code, phone) |
| Current user | `?assigneeId=me`, `?driverId=me` | Literal `me` resolves to the caller |
| Archived | `?includeArchived=true` | Default lists exclude `ARCHIVED` |

Only filters documented per endpoint are accepted; unknown query parameters return `400 VALIDATION_FAILED`.

### 5.5 Sorting

`?sort=-createdAt,orderNo` — comma-separated, `-` for descending. Each endpoint allow-lists sortable fields backed by an index (default `-createdAt`). Others: `400 INVALID_SORT_FIELD`.

### 5.6 Errors (RFC 9457 Problem Details)

```http
HTTP/1.1 422 Unprocessable Content
Content-Type: application/problem+json
Content-Language: en
X-Request-Id: 7f3c2a9e4b1d4c8a

{
  "type": "https://api.example.com/problems/stock-insufficient",
  "title": "Not enough stock",
  "status": 422,
  "detail": "2 lines cannot be reserved in warehouse Dhaka Central.",
  "instance": "/api/v1/orders/0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a/approve",
  "code": "STOCK_INSUFFICIENT",
  "requestId": "7f3c2a9e4b1d4c8a",
  "errors": [
    {
      "pointer": "/lines/0",
      "code": "STOCK_INSUFFICIENT",
      "detail": "Requested 264 pcs, available 200 pcs.",
      "data": { "productId": "0193e011-...", "requestedBase": 264, "availableBase": 200 }
    }
  ]
}
```

- `code` is stable and documented in section 8; clients branch on `code`, never on `title`/`detail`.
- `errors[]` is present for validation and multi-item failures; `pointer` is a JSON Pointer into the request body (or `parameter` for query parameters).
- `type` URIs resolve to the error documentation page.
- 5xx bodies never contain stack traces or SQL; they carry `code: INTERNAL_ERROR` and `requestId`.

Validation example (400):

```json
{
  "type": "https://api.example.com/problems/validation-failed",
  "title": "The request is not valid",
  "status": 400,
  "code": "VALIDATION_FAILED",
  "requestId": "a1b2c3d4e5f60718",
  "errors": [
    { "pointer": "/phone", "code": "PHONE_INVALID", "detail": "Use international format, e.g. +8801711000000." },
    { "pointer": "/creditLimit/amountMinor", "code": "MIN_VALUE", "detail": "Must be 0 or more." }
  ]
}
```

### 5.7 Concurrency (ETag / If-Match)

- Every single-resource response carries `ETag: "<version>"` (the row's `version` column, strong validator), and the body includes `"version": 7`.
- `PUT` and `PATCH` **require** `If-Match`. Missing: `428 PRECONDITION_REQUIRED`. Mismatch: `412 VERSION_CONFLICT` with the current version in `data.currentVersion`.
- Action sub-resources (`/submit`, `/approve`, ...) accept `If-Match` optionally. The SPA always sends it for actions taken from a detail screen so that a user never approves an order that changed since they looked at it. Without it, state validation still applies (`409 ORDER_INVALID_TRANSITION`).
- `GET` supports `If-None-Match` → `304`.

```http
PATCH /api/v1/retailers/0193e0b7-1111-7aaa-9bbb-000000000001
If-Match: "7"
Content-Type: application/merge-patch+json

{ "address": { "line1": "12 Kawran Bazar Road" } }
```

### 5.8 Idempotency

- Header: `Idempotency-Key: <UUID>` (client-generated, ideally UUIDv7). Stored in `idempotency_keys` with scope (tenant, user, method, route template), SHA-256 of the canonicalised body, response status and body; retained **24 hours**.
- Marked per endpoint in section 6: **Req** = required (missing → `400 IDEMPOTENCY_KEY_REQUIRED`), **Opt** = honoured if sent, **—** = not applicable (GET, PUT, PATCH, naturally idempotent actions).
- Semantics:

| Situation | Result |
|---|---|
| First request | Processed; response stored (including 4xx business errors, excluding 5xx and 429) |
| Same key, same body, completed | Original status and body replayed; header `Idempotent-Replayed: true` |
| Same key, same body, still running | `409 IDEMPOTENCY_REQUEST_IN_PROGRESS` + `Retry-After: 1` |
| Same key, different body | `422 IDEMPOTENCY_KEY_REUSED` |
| Same key, different endpoint or user | Treated as a different key (scope differs) |
| Key older than 24 h | Treated as new |

- 5xx responses are not stored, so a retry re-executes; handlers are transactional so a failed attempt has no effect.
- Offline delivery actions carry their own per-action keys inside the sync batch (5.12, 7.6).

### 5.9 Rate limits

Token buckets in the cell (Redis from stage 2; in-process with sticky fallback in the MVP). Headers per the IETF RateLimit fields draft:

```http
RateLimit-Policy: "user";q=600;w=60, "tenant";q=6000;w=60
RateLimit: "user";r=412;t=23
```

| Scope | Limit |
|---|---|
| Per user (staff and retailer) | 600 requests / min |
| Per tenant | 6,000 requests / min (plan-dependent) |
| Login per account / per IP | 10 / 15 min / 30 / 15 min |
| OTP request per phone / per IP | 3 / 15 min and 10 / day / 20 / hour |
| OTP SMS per tenant | Daily spend cap (`tenant_settings.smsDailyCap`) |
| Imports per tenant | 5 concurrent jobs |

On limit: `429 RATE_LIMITED` with `Retry-After` (seconds).

### 5.10 Asynchronous jobs

Imports and exports return `202 Accepted` with `Location: /api/v1/imports/{id}` (or `/exports/{id}`) and the job body. Clients poll with backoff (1 s, 2 s, 5 s, then every 5 s).

```json
{
  "id": "0193e0f1-2222-7ccc-8ddd-000000000010",
  "type": "OPENING_STOCK",
  "status": "VALIDATING",
  "fileName": "opening-stock-dhaka.csv",
  "rowsTotal": 1250,
  "rowsProcessed": 400,
  "rowsFailed": 0,
  "errorReportUrl": null,
  "createdAt": "2026-12-15T09:30:00Z",
  "completedAt": null
}
```

Import job statuses (D55): `QUEUED` → `VALIDATING` → `COMPLETED`, or `FAILED` (validation errors; nothing applied, all-or-nothing per D6), or `CANCELLED` (cancelled while `QUEUED` or `VALIDATING`). Validation and apply run in one job; `rowsProcessed` covers both. Export job statuses (D55): `QUEUED` → `RUNNING` → `COMPLETED` → `EXPIRED` (file deleted after 7 days), or `FAILED`. `errorReportUrl` points to a CSV with row number, column, code and message. Jobs run under the tenant job runner (D13).

### 5.11 Money, quantities, dates

- Money: `{ "amountMinor": 125000, "currency": "BDT" }`. `amountMinor` is an integer (JSON number, safe below 2^53). Currency ISO 4217, a tenant has one currency in the MVP. Discounts are rounded half-up to the minor unit per line; totals are sums of rounded line values.
- Percentages: integer **basis points** (`manualDiscountBps: 200` = 2.00%).
- Quantities: integers. Order lines carry `quantity` in the chosen unit and `quantityBase` in the product's base unit (D7); stock, pick and delivery quantities are always `...Base`.
- Timestamps: ISO-8601 UTC with `Z` (`2026-12-15T09:30:00Z`), millisecond precision optional. Business dates (trip date, go-live date, `paidOn`) are ISO dates (`2026-12-15`) in the tenant's IANA time zone (`tenant_settings.timeZone`, e.g. `Asia/Dhaka`).
- Phone numbers: E.164 strings.

### 5.12 Offline-originated requests

Delivery actions created offline carry `occurredAt` (device time) and `idempotencyKey`. The server stores `occurredAt` as reported, sets `receivedAt` itself, orders actions per delivery by (`occurredAt`, device `sequence`), and uses `receivedAt` for all ledger timestamps. If `occurredAt` is more than 5 minutes in the future it is stored with `clockSkewSuspected: true` and the action result carries warning `CLOCK_SKEW_SUSPECTED`. Server state wins on conflict (D9): conflicting actions are rejected individually, never the whole batch.

### 5.13 Localisation

- `Accept-Language` (`en`, `bn`; default `en`) selects the language of `title`, `detail` and notification text; the response carries `Content-Language`.
- Error `code`, enum values and field names are never localised.
- Catalogue data (product names) is returned as stored; multilingual catalogue is post-MVP.

---

## 6. Endpoint catalogue

All paths are relative to `/api/v1`. Idem: **Req** / **Opt** / **—** (5.8). Every list endpoint supports `limit`, `cursor`, `sort` and the filters listed.

### 6.1 Resource → table map

| Resource path | Table(s) | State field / values |
|---|---|---|
| `/users`, `/users/{id}/roles` | `users`, `user_roles` | `status`: `INVITED`, `ACTIVE`, `DISABLED` |
| `/invitations` | `invitations` | `PENDING`, `ACCEPTED`, `REVOKED`, `EXPIRED` |
| `/auth/*`, `/portal/auth/otp/*` | `refresh_tokens`, `password_reset_tokens`, `otp_challenges` | OTP: `ACTIVE`, `VERIFIED`, `EXPIRED`, `LOCKED` (D28) |
| `/tenant-settings` | `tenant_settings` | — |
| `/tax-rates` | `tax_rates` (D34) | `ACTIVE`, `ARCHIVED` |
| `/categories` | `categories` | `ACTIVE`, `ARCHIVED` |
| `/products`, `/products/{id}/units` | `products`, `product_units` | `ACTIVE`, `ARCHIVED` |
| `/warehouses` | `warehouses` | `ACTIVE`, `ARCHIVED` |
| `/routes`, `/routes/{id}/assignments` | `routes`, `route_assignments` | `ACTIVE`, `ARCHIVED` |
| `/retailers`, `/retailers/{id}/users` | `retailers`, `retailer_users` (+ `users`) | `ACTIVE`, `BLOCKED`, `ARCHIVED` |
| `/price-lists`, `/price-lists/{id}/items` | `price_lists`, `price_list_items` | `ACTIVE`, `ARCHIVED` |
| `/discount-rules` | `discount_rules` | `ACTIVE`, `ARCHIVED`; `type`: `PERCENT`, `FLAT_PER_UNIT`, `BUY_X_GET_Y` |
| `/imports` | `import_jobs` | `QUEUED`, `VALIDATING`, `FAILED`, `COMPLETED`, `CANCELLED` |
| `/exports` | `export_jobs` | `QUEUED`, `RUNNING`, `FAILED`, `COMPLETED`, `EXPIRED` |
| `/users/{id}/warehouses` | `user_warehouses` | — |
| `/orders`, `/orders/{id}/history` | `orders`, `order_lines`, `order_status_history`, `order_counters` | Canonical order states |
| `/stock/balances`, `/stock/movements`, `/stock/receipts` | `stock_balances`, `stock_movements` | Movement `type`: canonical list |
| `/stock/adjustments` | `stock_adjustment_requests` | `PENDING`, `APPROVED`, `REJECTED` |
| `/stock/counts` | `stock_counts`, `stock_count_lines` (D60) | `DRAFT`, `SUBMITTED`, `CLOSED` |
| `/pick-tasks` | `pick_tasks`, `pick_task_lines` | `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` |
| `/delivery-trips` | `delivery_trips` | `PLANNED`, `DISPATCHED`, `RETURNED`, `CLOSED`, `CANCELLED` |
| `/deliveries` | `deliveries`, `delivery_lines` | `PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED` |
| `/returns` | `returns`, `return_lines` | `REQUESTED`, `APPROVED`, `REJECTED`, `RECEIVED` |
| `/receivables/entries`, `/receivables/balances` | `receivable_entries`, `retailer_balances` | Entry `type`: `OPENING_BALANCE`, `INVOICE`, `PAYMENT`, `CREDIT_NOTE`, `ADJUSTMENT` |
| `/payments` | `payments` | `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED` |
| `/receivables/adjustments` | `receivable_adjustment_requests` (D54) | `PENDING`, `APPROVED`, `REJECTED` (+ `selfApproved`) |
| `/discrepancies` | `discrepancies` | `OPEN`, `RESOLVED` |
| `/audit-log` | `audit_log` | — (singular by convention: it is one log) |
| `/notifications` | `notifications` | `readAt` null / set |
| `/portal/cart` | `carts`, `cart_items` | — |
| `/platform/tenants` | `tenants` (control plane + cell) | `PROVISIONING`, `ACTIVE`, `SUSPENDED`, `CLOSED` |

### 6.2 Auth and session

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| POST | `/auth/login` | anonymous | Staff email + password login | — |
| POST | `/auth/otp/request` | anonymous (app host) | Staff phone OTP request, `PHONE_OTP` users only (D46; always 202) | — |
| POST | `/auth/otp/verify` | anonymous (app host) | Staff phone OTP verify, log in | — |
| POST | `/auth/refresh` | cookie + CSRF | Rotate refresh token, new access token | — |
| POST | `/auth/logout` | cookie + CSRF | Revoke current session | — |
| POST | `/auth/logout-all` | authenticated | Revoke all sessions of the caller | — |
| POST | `/auth/password/change` | authenticated (staff) | Change password (current + new); revokes other sessions | — |
| POST | `/auth/password-reset/request` | anonymous | Send reset email (always 202) | — |
| POST | `/auth/password-reset/confirm` | anonymous | Set new password with token | — |
| GET | `/auth/invitations/preview` | anonymous | Show invitation details for `?token=` | — |
| POST | `/auth/invitations/accept` | anonymous | Accept invitation, set password, log in | — |
| POST | `/portal/auth/otp/request` | anonymous (shop host) | Send OTP to phone (always 202) | — |
| POST | `/portal/auth/otp/verify` | anonymous (shop host) | Verify OTP, log in | — |
| GET | `/me` | authenticated | Current user, roles, permissions, tenant summary, feature flags | — |
| PATCH | `/me` | authenticated | Update own name, language, notification preferences | — |
| GET | `/meta/version` | anonymous | Build and API version | — |

### 6.3 Users, roles, invitations

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/users` | `users.read` | List staff users; filters `status`, `role`, `q` | — |
| GET | `/users/{id}` | `users.read` | Get user | — |
| PATCH | `/users/{id}` | `users.manage` | Update name, phone, language | — |
| PUT | `/users/{id}/roles` | `users.manage` | Replace role set (cannot remove the last Owner: `422 LAST_OWNER`) | — |
| GET | `/users/{id}/warehouses` | `users.read` | Assigned warehouses | — |
| PUT | `/users/{id}/warehouses` | `users.manage` | Replace assigned warehouses `{warehouseIds}` for warehouse staff/managers (D60) | — |
| POST | `/users/{id}/deactivate` | `users.manage` | Disable and revoke sessions | — |
| POST | `/users/{id}/reactivate` | `users.manage` | Re-enable | — |
| GET | `/roles` | `users.read` | Roles and their permissions (read-only) | — |
| GET | `/invitations` | `users.read` | List invitations; filter `status` | — |
| POST | `/invitations` | `users.manage` | Invite staff `{loginMethod (EMAIL_PASSWORD, PHONE_OTP), email or phone, name, roles}` (D46); email link or SMS link; enforces plan user limit | Opt |
| POST | `/invitations/{id}/resend` | `users.manage` | Re-send with new token | — |
| POST | `/invitations/{id}/revoke` | `users.manage` | Revoke pending invitation | — |

### 6.4 Tenant settings

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/tenant-settings` | `settings.read` | Name, time zone, currency, `goLiveDate`, `manualDiscountCapBps` (default 500; caps the manual discount only, D60), `pricesIncludeTax` (default `true`, D34), `portalShowBalance` (default `true`, D38), `smsOnDispatch` (default `false`, D31, D41), `returnWindowDays` (default 7, D50), `defaultPriceListId` (one per tenant), `orderNoPrefix`, `smsDailyCap`, `lowStockDefaultBase` | — |
| PATCH | `/tenant-settings` | `settings.manage` | Update (If-Match). `currency` immutable after first order | — |
| GET | `/tax-rates` | `settings.read` | Tax rates per tax category (D34) | — |
| POST | `/tax-rates` | `settings.manage` | Create `{categoryCode, name, rateBps}` (unique per tenant) | Opt |
| PATCH | `/tax-rates/{id}` | `settings.manage` | Update name/rate (applies to orders priced after the change) | — |
| POST | `/tax-rates/{id}/archive` | `settings.manage` | Archive (blocked while products use it) | — |

### 6.5 Catalogue: categories, products, units, warehouses

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/categories` | `catalogue.read` | List (two levels); filter `parentId`, `q` | — |
| POST | `/categories` | `catalogue.manage` | Create (parent must be top-level) | Opt |
| GET / PATCH | `/categories/{id}` | read / manage | Get / update | — |
| POST | `/categories/{id}/archive`, `/restore` | `catalogue.manage` | Archive / restore (archive blocked if active products) | — |
| GET | `/products` | `catalogue.read` | List; filters `categoryId`, `status`, `q` (name, SKU), `barcode` (exact) | — |
| POST | `/products` | `catalogue.manage` | Create with `sku`, `name`, `barcode?`, `categoryId`, `baseUnit`, `taxCategory` | Opt |
| GET / PATCH | `/products/{id}` | read / manage | Get (includes units) / update | — |
| POST | `/products/{id}/archive`, `/restore` | `catalogue.manage` | Archive / restore | — |
| GET | `/products/{id}/units` | `catalogue.read` | List units with `factorToBase` | — |
| POST | `/products/{id}/units` | `catalogue.manage` | Add unit (e.g. `CASE`, factor 24) | Opt |
| PATCH | `/products/{id}/units/{unitId}` | `catalogue.manage` | Rename; factor immutable once used (`409 UNIT_IN_USE`) | — |
| POST | `/products/{id}/units/{unitId}/archive` | `catalogue.manage` | Archive unit | — |
| GET | `/warehouses` | `warehouses.read` | List | — |
| POST | `/warehouses` | `warehouses.manage` | Create (plan limit) | Opt |
| GET / PATCH | `/warehouses/{id}` | read / manage | Get / update | — |
| POST | `/warehouses/{id}/archive`, `/restore` | `warehouses.manage` | Archive blocked if stock on hand | — |

### 6.6 Routes and retailers

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/routes` | `routes.read` | List; filters `warehouseId`, `visitDay`, `assigneeId=me` | — |
| POST | `/routes` | `routes.manage` | Create `code`, `name`, `warehouseId`, `visitWeekdays` | Opt |
| GET / PATCH | `/routes/{id}` | read / manage | Get / update | — |
| POST | `/routes/{id}/archive`, `/restore` | `routes.manage` | Archive blocked while retailers assigned | — |
| GET | `/routes/{id}/assignments` | `routes.read` | Sales reps assigned | — |
| PUT | `/routes/{id}/assignments` | `routes.manage` | Replace assigned sales reps `{userIds}` | — |
| GET | `/retailers` | `retailers.read` | List (scoped); filters `routeId`, `status`, `q` (name, code, phone), `priceListId` | — |
| POST | `/retailers` | `retailers.manage` | Create (`routeId` required, sales rep only on own routes) | Opt |
| GET / PATCH | `/retailers/{id}` | read / manage | Get (includes balance summary if `receivables.read`) / update | — |
| PUT | `/retailers/{id}/credit` | `retailers.credit.manage` | Set `creditLimit` and `priceListId` (audited) | — |
| POST | `/retailers/{id}/block`, `/unblock`, `/archive` | `retailers.manage` | Blocked retailers cannot place orders | — |
| GET | `/retailers/{id}/users` | `retailers.read` | Portal users of the retailer | — |
| POST | `/retailers/{id}/users` | `retailers.manage` | Add portal user by phone; SMS invitation link | Opt |
| POST | `/retailers/{id}/users/{userId}/deactivate` | `retailers.manage` | Disable portal user, revoke sessions | — |

### 6.7 Pricing: price lists and discount rules

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/price-lists` | `pricing.read` | List | — |
| POST | `/price-lists` | `pricing.manage` | Create `name`, `isDefault` | Opt |
| GET / PATCH | `/price-lists/{id}` | read / manage | Get / update | — |
| GET | `/price-lists/{id}/items` | `pricing.read` | Items; filters `productId`, `q` | — |
| PUT | `/price-lists/{id}/items` | `pricing.manage` | Bulk upsert up to 500 items `{productId, unitId, price}` (If-Match on list) | — |
| DELETE | `/price-lists/{id}/items/{itemId}` | `pricing.manage` | Remove item | — |
| GET | `/discount-rules` | `pricing.read` | List; filters `type`, `priceListId`, `productId`, `categoryId`, `activeOn` (date) | — |
| POST | `/discount-rules` | `pricing.manage` | Create: `type`, target (`productId` xor `categoryId`), scope (`priceListId` or all retailers), `validFrom`, `validTo`, `priority`, params (`percentBps` / `amountPerUnit` / `buyQuantityBase` + `freeQuantityBase`); `BUY_X_GET_Y` requires `productId`. Selection: one rule per line — the matching rule with the largest discount value wins (free units valued at the line's unit price), `priority` breaks ties (D49) | Opt |
| GET / PATCH | `/discount-rules/{id}` | read / manage | Get / update | — |
| POST | `/discount-rules/{id}/archive` | `pricing.manage` | Deactivate | — |
| POST | `/pricing/quote` | `orders.create` | Price a prospective set of lines for a retailer without saving (used by order form) | — |

### 6.8 Imports and exports

`{type}` ∈ `categories`, `products`, `retailers`, `routes`, `price-lists`, `opening-stock`, `opening-balances`.

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/imports/templates/{type}` | per type | Download CSV template with header and example row | — |
| POST | `/imports/{type}` | `imports.catalogue` / `imports.opening-stock` / `imports.opening-balances` | Upload CSV (`multipart`, field `file`, `warehouseId` for opening stock) → 202 job. Opening types after `goLiveDate`: `422 OPENING_IMPORT_AFTER_GO_LIVE` (D36) | Req |
| GET | `/imports` | any import permission | List jobs; filters `type`, `status` | — |
| GET | `/imports/{id}` | any import permission | Job status | — |
| GET | `/imports/{id}/error-report` | any import permission | CSV error report | — |
| POST | `/imports/{id}/cancel` | any import permission | Cancel while `QUEUED` or `VALIDATING` → `CANCELLED` (`409 IMPORT_NOT_CANCELLABLE` otherwise) | — |
| POST | `/exports/{type}` | read permission of the data | `orders`, `stock-balances`, `receivables` CSV export → 202 job | Opt |
| GET | `/exports` | any export creator | Own export jobs | — |
| GET | `/exports/{id}` | creator | Status and short-lived download URL (`410 EXPORT_EXPIRED` after 7 days) | — |

Opening stock rows post `OPENING_BALANCE` stock movements; opening balance rows post `OPENING_BALANCE` receivable entries. Both are rejected (`422 OPENING_IMPORT_ALREADY_APPLIED`) for a warehouse/product or retailer that already has an opening balance. After go-live, corrections use stock adjustments and receivable adjustments (D36).

### 6.9 Orders

Order states and transitions are exactly the canonical state machine. Transitions are action sub-resources; some are performed through the pick-task, trip or delivery resources because that is where the operational event happens.

| From → To | Endpoint | Permission | Stock / ledger effect |
|---|---|---|---|
| DRAFT → SUBMITTED → ACCEPTED or ON_HOLD | `POST /orders/{id}/submit` | `orders.create` | ACCEPTED: `RESERVE` |
| ON_HOLD → ACCEPTED | `POST /orders/{id}/approve` | `orders.approve` | `RESERVE` |
| SUBMITTED / ON_HOLD → REJECTED | `POST /orders/{id}/reject` (reason required) | `orders.approve` | — |
| ACCEPTED → PICKING | `POST /pick-tasks/{id}/start` | `picking.perform` | — |
| PICKING → PACKED | `POST /pick-tasks/{id}/complete` | `picking.perform` | `RELEASE` short-picked qty |
| PACKED → DISPATCHED | `POST /delivery-trips/{id}/dispatch` | `trips.manage` | `DISPATCH` |
| DISPATCHED → DELIVERED / PARTIALLY_DELIVERED | `POST /deliveries/{id}/confirm` or sync `CONFIRM` | `deliveries.perform` | `INVOICE` for delivered value now; `DELIVERY_RETURN` for undelivered qty at trip check-in (D24) |
| DISPATCHED → DELIVERY_FAILED | `POST /deliveries/{id}/fail` or sync `FAIL` | `deliveries.perform` | `DELIVERY_RETURN` all qty at trip check-in (D24) |
| DELIVERY_FAILED → PACKED | `POST /orders/{id}/reschedule` | `orders.reschedule` | `RESERVE` returned qty |
| DELIVERY_FAILED → CANCELLED | `POST /orders/{id}/cancel` | `orders.cancel.accepted` | — |
| DRAFT / SUBMITTED / ON_HOLD → CANCELLED | `POST /orders/{id}/cancel` | `orders.create` (own) or `orders.approve` | — |
| ACCEPTED → CANCELLED | `POST /orders/{id}/cancel` | `orders.cancel.accepted` | `RELEASE` |
| PICKING / PACKED → CANCELLED | `POST /orders/{id}/cancel` (reason required) | `orders.cancel.fulfilment` | `RELEASE`; pick task cancelled, put-away recorded |

`SUBMITTED` is a transient state inside `submit`: the response is always `ACCEPTED` or `ON_HOLD` (both written to history). Any other transition returns `409 ORDER_INVALID_TRANSITION` with `data.currentStatus` and `data.allowedActions`. Every transition writes `order_status_history` and one audit entry.

`DELIVERY_RETURN` movements are posted when the Warehouse manager checks the trip in (`POST /delivery-trips/{id}/check-in`, D24); `reschedule` is allowed only after that (`409 ORDER_DELIVERY_RETURN_PENDING`).

**Submit rules** (in order): hard validations (active products and units, resolved prices, retailer not blocked) → **stock**: every paid line must fit available stock (`onHand − reserved`), otherwise `422 STOCK_INSUFFICIENT` listing the short lines with `availableBase`, and the order stays `DRAFT` — no backorders (D21); a short **free-goods** line does not refuse the submit: its quantity is reduced to what is available and the response carries a `warnings[]` entry `FREE_GOODS_REDUCED` (D48) → soft rules, any failing one puts the order `ON_HOLD` with all failing reasons: `CREDIT_LIMIT` (balance + value of orders in `ACCEPTED`, `PICKING`, `PACKED`, `DISPATCHED` + this order > credit limit, D4/D22), `DISCOUNT_CAP` (manual discount above `manualDiscountCapBps`, D3), `POSSIBLE_DUPLICATE` (same retailer, same products and quantities, submitted within 10 minutes on any channel, earlier order not cancelled, D23) → otherwise `ACCEPTED` with `RESERVE`. The order's warehouse defaults to the retailer's route warehouse; staff may override (D38).

**Sales-rep drafts (D47).** The sales-rep mobile pages autosave drafts on the device; they reach the server either as a server `DRAFT` (`POST /orders`) or directly with `submit: true`. The device generates the `Idempotency-Key` when the draft is created and reuses it on every retry, so a reconnect never creates a second order. Submitting always requires a connection.

**Warnings.** Successful responses may carry `warnings: [{code, detail, pointer, data}]` (non-fatal; codes in 8.7).

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/orders` | `orders.read` | List (scoped); filters `status`, `retailerId`, `routeId`, `warehouseId`, `source` (`STAFF`, `PORTAL`), `createdById=me`, `holdReason`, `createdFrom/To`, `q` (orderNo); sort `createdAt`, `orderNo`, `submittedAt` | — |
| POST | `/orders` | `orders.create` | Create `DRAFT` with lines; server prices lines, applies the matching rule with the largest discount value (`priority` breaks ties, D49), generates free lines; `submit: true` creates and submits in one call | **Req** |
| GET | `/orders/{id}` | `orders.read` | Order with lines, totals, hold reasons, allowed actions | — |
| PATCH | `/orders/{id}` | `orders.create` | Edit header/lines in `DRAFT`, `SUBMITTED`, `ON_HOLD` (re-validated; an `ON_HOLD` order is re-evaluated and may become `ACCEPTED`) | — |
| GET | `/orders/{id}/history` | `orders.read` | `order_status_history` timeline | — |
| POST | `/orders/{id}/submit` | `orders.create` | Submit rules above → `ACCEPTED` or `ON_HOLD`, or `422 STOCK_INSUFFICIENT` | **Req** |
| POST | `/orders/{id}/approve` | `orders.approve` | `ON_HOLD` → `ACCEPTED` with optional `note`; reserves stock (re-checked, may return `422 STOCK_INSUFFICIENT`); approver ≠ creator unless Owner (`422 ORDER_SELF_APPROVAL`) | Opt |
| POST | `/orders/{id}/reject` | `orders.approve` | → `REJECTED`, `reason` required | Opt |
| POST | `/orders/{id}/cancel` | see transitions | → `CANCELLED`, `reason` required from `ACCEPTED` onwards | Opt |
| POST | `/orders/{id}/reschedule` | `orders.reschedule` | `DELIVERY_FAILED` → `PACKED`; re-reserves | Opt |
| GET | `/orders/{id}/invoice` | `orders.read` | Delivery invoice (JSON; `Accept: application/pdf` for PDF) once delivered | — |

### 6.10 Stock

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/stock/balances` | `stock.read` | `onHandBase`, `reservedBase`, `availableBase`; filters `warehouseId`, `productId`, `categoryId`, `lowStock=true`, `q` | — |
| GET | `/stock/movements` | `stock.read` | Ledger; filters `warehouseId`, `productId`, `type`, `refType`, `refId`, `createdFrom/To` | — |
| POST | `/stock/receipts` | `stock.receive` | Goods receipt: `warehouseId`, `supplierRef`, `receivedAt`, lines `{productId, unitId, quantity}` → `RECEIPT` movements sharing a `receiptId` | **Req** |
| GET | `/stock/receipts/{receiptId}` | `stock.read` | Movements of one receipt | — |
| GET | `/stock/adjustments` | `stock.read` | Adjustment requests; filters `status`, `warehouseId`, `requestedById` | — |
| POST | `/stock/adjustments` | `stock.adjust.request` | Request `{warehouseId, productId, quantityBase (signed), reason, note}` → `PENDING` | **Req** |
| GET | `/stock/counts` | `stock.read` | Cycle counts; filters `warehouseId`, `status` | — |
| POST | `/stock/counts` | `stock.adjust.request` | Start a count `{warehouseId, note}` → `DRAFT` | **Req** |
| GET | `/stock/counts/{id}` | `stock.read` | Count with lines (`systemQty` shown only after submit) | — |
| PUT | `/stock/counts/{id}/lines` | `stock.adjust.request` | Replace counted lines `{lines[{productId, countedBase}]}` while `DRAFT` | — |
| POST | `/stock/counts/{id}/submit` | `stock.adjust.request` | `DRAFT` → `SUBMITTED`: snapshots `systemQty` per line; each variance becomes a `stock_adjustment_requests` row (reason `CYCLE_COUNT`, `systemQty`, `countedQty`); the count becomes `CLOSED` automatically when all its requests are decided (D30, D60) | Opt |
| GET | `/stock/adjustments/{id}` | `stock.read` | Get | — |
| POST | `/stock/adjustments/{id}/approve` | `stock.adjust.approve` | → `APPROVED`, posts `ADJUSTMENT_IN`/`ADJUSTMENT_OUT`; approver ≠ requester; `ADJUSTMENT_OUT` cannot drive `onHand` below `reserved` (`422 STOCK_INSUFFICIENT`) | Opt |
| POST | `/stock/adjustments/{id}/reject` | `stock.adjust.approve` | → `REJECTED` with reason | Opt |

Adjustment `reason` ∈ `CYCLE_COUNT`, `DAMAGED`, `EXPIRED`, `LOST`, `FOUND`, `OTHER`. Approval of `DAMAGED`/`LOST`/`CYCLE_COUNT` also creates a discrepancy record of type `ADJUSTMENT`. The stock-accuracy metric (share of counted lines with no variance) is derived from cycle counts. Damaged customer returns are written off automatically on return receipt (6.14), not through this endpoint.

### 6.11 Pick tasks

A pick task is created automatically (one per order, in the order's warehouse) when the order becomes `ACCEPTED`.

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/pick-tasks` | `picking.perform` | List; filters `status`, `warehouseId`, `assigneeId` (`me`), `routeId` | — |
| GET | `/pick-tasks/{id}` | `picking.perform` | Task with lines (`quantityToPickBase`, `quantityPickedBase`, free-goods flag) | — |
| PUT | `/pick-tasks/{id}/assignee` | `picking.assign` | Assign `{userId}` | — |
| POST | `/pick-tasks/{id}/start` | `picking.perform` | `PENDING` → `IN_PROGRESS`; order → `PICKING`; self-assigns if unassigned | Opt |
| POST | `/pick-tasks/{id}/lines/{lineId}/pick` | `picking.perform` | Record `quantityPickedBase` and `shortReason` when short; repeatable until complete (last write wins) | — |
| POST | `/pick-tasks/{id}/complete` | `picking.perform` | Confirm picked and packed; `RELEASE` for shorts; discrepancy `SHORT_PICK` per short line; order → `PACKED` | Opt |

### 6.12 Delivery trips

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/delivery-trips` | `trips.read` | List (driver sees own); filters `tripDate`, `routeId`, `driverId` (`me`), `status` | — |
| POST | `/delivery-trips` | `trips.manage` | Plan trip `{routeId, driverId, tripDate, vehicleNote, orderIds}`; orders must be `PACKED`; creates one `delivery` per order | **Req** |
| GET | `/delivery-trips/{id}` | `trips.read` | Trip with deliveries, retailer addresses and lines (cached offline by drivers) | — |
| PATCH | `/delivery-trips/{id}` | `trips.manage` | Change driver, vehicle note, date while `PLANNED` | — |
| PUT | `/delivery-trips/{id}/orders` | `trips.manage` | Replace order set while `PLANNED` | — |
| POST | `/delivery-trips/{id}/dispatch` | `trips.manage` | `PLANNED` → `DISPATCHED`; all orders → `DISPATCHED`; `DISPATCH` movements | Opt |
| POST | `/delivery-trips/{id}/mark-returned` | `deliveries.perform` (own trip) or `trips.manage` | Driver's "Back at warehouse" action: `DISPATCHED` → `RETURNED`; all deliveries must be resolved (`409 DELIVERIES_UNRESOLVED`). The PWA disables the action while offline actions are queued; the Warehouse manager can set it if the driver cannot (D44) | Opt |
| GET | `/delivery-trips/{id}/check-in-sheet` | `trips.manage` | Expected goods to come back per product: undelivered (short/refused/failed), excess free units (D25) and goods of returns collected on the trip | — |
| POST | `/delivery-trips/{id}/check-in` | `trips.manage` | `RETURNED` → `CLOSED`: body `{lines[{productId, countedBase}], returns[{returnId, decision (APPROVE, REJECT), lines[{returnLineId, condition}]}]}`; posts `DELIVERY_RETURN` for counted undelivered goods; any count difference vs expected creates a `CHECK_IN_VARIANCE` discrepancy; a `REJECT` decision does not restock the goods and opens a `REJECTED_RETURN` discrepancy (goods go back to the retailer on a later trip, D56); an `APPROVE` decision approves and receives a visit-recorded return in one step (`REQUESTED` → `APPROVED` → `RECEIVED`, both in history; posts `CUSTOMER_RETURN`, damaged write-off and `CREDIT_NOTE`) (D24, D29, D43) | **Req** |
| POST | `/delivery-trips/{id}/cancel` | `trips.manage` | Cancel while `PLANNED` (orders stay `PACKED`) | — |

Trip lifecycle (D28): `PLANNED` → `DISPATCHED` → `RETURNED` → `CLOSED`; `PLANNED` → `CANCELLED`.

### 6.13 Deliveries (incl. offline sync)

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/deliveries` | `trips.read` | List; filters `tripId`, `driverId=me`, `status`, `retailerId` | — |
| GET | `/deliveries/{id}` | `trips.read` | Delivery with lines | — |
| POST | `/deliveries/{id}/confirm` | `deliveries.perform` | Online confirm: lines `{orderLineId, deliveredBase, shortBase, refusedBase, reason}` + `occurredAt` → `DELIVERED` or `PARTIALLY_DELIVERED`; posts `INVOICE` | **Req** |
| POST | `/deliveries/{id}/fail` | `deliveries.perform` | `reason` ∈ `SHOP_CLOSED`, `RETAILER_REFUSED`, `NO_PAYMENT`, `ADDRESS_NOT_FOUND`, `VEHICLE_ISSUE`, `OTHER` + `occurredAt` → `FAILED`, order `DELIVERY_FAILED` | **Req** |
| POST | `/deliveries/{id}/returns` | `deliveries.perform` | Record goods the retailer hands back during the visit `{lines[{orderLineId, quantityBase, condition, reason}], occurredAt}` → creates a `returns` record `REQUESTED`; goods travel on the trip (D29) | **Req** |
| POST | `/deliveries/sync` | `deliveries.perform` | Offline batch (≤ 100 actions: `CONFIRM`, `FAIL`, `RETURN`, `COLLECT`) with per-action idempotency keys; per-action results (7.6) | per action |

Per line: `deliveredBase + shortBase + refusedBase = dispatched quantity` (`422 DELIVERY_QUANTITY_MISMATCH`). `shortBase` (missing from the vehicle) and `refusedBase` (retailer refused) are both expected back at check-in; only differences found at check-in create discrepancies. Delivery actions (D59): `CONFIRM` (line quantities including shortages), `FAIL`, `RETURN` (D29) and `COLLECT` (field cash/cheque collection, D32). All four can be sent online through their endpoints or offline through `POST /deliveries/sync`; `COLLECT` has the body of `POST /payments/collections` plus `idempotencyKey`, `sequence` and `occurredAt`, and needs `payments.collect`.

**Free goods after shortages (D25, D58):** on confirm, each free line (linked to its paid line by `parentLineId`; X and Y in base units) is recalculated as `floor(paidDeliveredBase / X) × Y`, capped at the free quantity picked; the server overrides the client's `deliveredBase` for free lines and returns the corrected value; excess free units are expected back at check-in. The `INVOICE` is the sum of delivered paid quantity × the line's net unit price (tax included or added per `pricesIncludeTax`).

### 6.14 Returns (after delivery)

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/returns` | `orders.read` | List; filters `status`, `retailerId`, `orderId` | — |
| POST | `/returns` | `returns.request` | Record `{orderId, lines[{orderLineId, quantityBase, condition (GOOD, DAMAGED), reason}]}` for a `DELIVERED`/`PARTIALLY_DELIVERED` order; quantity ≤ delivered − already returned → `REQUESTED` | **Req** |
| GET | `/returns/{id}` | `orders.read` | Get | — |
| POST | `/returns/{id}/approve` | `returns.approve` | `REQUESTED` → `APPROVED` (Warehouse manager or Owner); no ledger effect yet | Opt |
| POST | `/returns/{id}/reject` | `returns.approve` | → `REJECTED` with reason | Opt |
| POST | `/returns/{id}/receive` | `returns.receive` | `APPROVED` → `RECEIVED` in `{warehouseId}`: `CUSTOMER_RETURN` for all lines, then `ADJUSTMENT_OUT` (reason `DAMAGED`, approved by the return's approver) for `DAMAGED` lines, and the `CREDIT_NOTE` at the line's net unit price, all in one transaction (D26, D27) | Opt |

### 6.15 Receivables and payments

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/receivables/balances` | `receivables.read` | `retailer_balances`: `balance`, `openOrdersValue`, `creditLimit`, `availableCredit`, `lastPaymentAt`; filters `routeId`, `overLimit=true`, `q` | — |
| GET | `/receivables/balances/{retailerId}` | `receivables.read` | One retailer | — |
| GET | `/receivables/entries` | `receivables.read` | Append-only ledger; filters `retailerId`, `type`, `postedFrom/To`, `refId` | — |
| GET | `/retailers/{id}/statement` | `receivables.read` | Statement for `?from=&to=` (dates): opening, entries with running balance, closing; `Accept: application/pdf` | — |
| GET | `/payments` | `receivables.read` | List; filters `status`, `retailerId`, `method`, `source` (`OFFICE`, `FIELD`, `PORTAL`), `collectedById` | — |
| POST | `/payments` | `payments.record` | Accountant records `{retailerId, amount, method, reference, paidOn, note}` → `VERIFIED`, posts `PAYMENT` | **Req** |
| GET | `/payments/{id}` | `receivables.read` | Get | — |
| POST | `/payments/collections` | `payments.collect` | Driver or sales rep records a field collection `{retailerId, amount, method (CASH, CHEQUE), reference, collectedAt}` → `PENDING_VERIFICATION`, `source = FIELD`, `collectedBy` = caller (D32) | **Req** |
| POST | `/payments/{id}/verify` | `payments.verify` | Portal or field payment `PENDING_VERIFICATION` → `VERIFIED` (for field collections: handover confirmed); posts `PAYMENT` (optionally corrected `amount`, audited) | Opt |
| POST | `/payments/{id}/reject` | `payments.verify` | → `REJECTED` with reason; retailer notified | Opt |
| GET | `/receivables/adjustments` | `receivables.read` | Adjustment requests; filter `status` | — |
| POST | `/receivables/adjustments` | `receivables.adjust` | Request `{retailerId, amount (signed), reason}` → `PENDING` | **Req** |
| POST | `/receivables/adjustments/{id}/approve` | `receivables.adjust.approve` | Owner approves → posts `ADJUSTMENT` entry; approver ≠ requester | Opt |
| POST | `/receivables/adjustments/{id}/reject` | `receivables.adjust.approve` | Reject with reason | Opt |

Payment `method` ∈ `CASH`, `CHEQUE`, `BANK_TRANSFER`, `MOBILE_WALLET`. Payments reduce the running balance; allocation to individual invoices is post-MVP (D33). `/portal/account` and `/portal/invoices` return `404` when `portalShowBalance` is off (D38).

### 6.16 Discrepancies, audit log, dashboard, notifications

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/discrepancies` | `discrepancies.read` | Filters `status`, `type` (`SHORT_PICK`, `CHECK_IN_VARIANCE`, `REJECTED_RETURN`, `ADJUSTMENT`, `RECONCILIATION`), `warehouseId`, `productId`, `createdFrom/To` | — |
| GET | `/discrepancies/{id}` | `discrepancies.read` | Get with linked reference | — |
| POST | `/discrepancies/{id}/resolve` | `discrepancies.resolve` | `{resolution (WRITTEN_OFF, FOUND, CHARGED_TO_STAFF, SUPPLIER_CLAIM, NO_ACTION), note}` → `RESOLVED`; stock corrections go through adjustments | Opt |
| GET | `/audit-log` | `audit.read` | Filters `entityType`, `entityId`, `actorId`, `action`, `createdFrom/To`; entries include `before`, `after`, `reason`, `requestId` | — |
| GET | `/dashboard/summary` | `dashboard.read` | Orders by status, today's throughput, on-hold count, low stock, open discrepancies, receivables totals; `?warehouseId=`; cached 60 s (`Cache-Control: private, max-age=60`) | — |
| GET | `/notifications` | authenticated | Own notifications; filter `unread=true` | — |
| GET | `/notifications/unread-count` | authenticated | `{count}` (polled every 60 s) | — |
| POST | `/notifications/{id}/read` | authenticated | Mark read | — |
| POST | `/notifications/read-all` | authenticated | Mark all read | — |

### 6.17 Portal (`{tenant}.shop.example.com`, retailer scope)

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| GET | `/portal/me` | authenticated (portal) | User, retailer, route visit days, feature flags | — |
| GET | `/portal/catalogue` | `portal.catalogue.read` | Active products with resolved prices for this retailer, active discount rules, availability hint (`IN_STOCK`, `LOW`, `OUT`; never exact quantities); filters `categoryId`, `q`, `barcode` | — |
| GET | `/portal/catalogue/categories` | `portal.catalogue.read` | Category tree | — |
| GET | `/portal/cart` | `portal.cart.manage` | Server-side cart with priced lines and free goods preview | — |
| PUT | `/portal/cart` | `portal.cart.manage` | Replace cart items `{items[{productId, unitId, quantity}]}` (If-Match) | — |
| DELETE | `/portal/cart` | `portal.cart.manage` | Empty cart | — |
| POST | `/portal/orders` | `portal.orders.create` | Place the current cart (`{cartVersion, note}`): creates order with `source = PORTAL` and submits it; cart emptied | **Req** |
| GET | `/portal/orders` | `portal.orders.read` | Own orders; filters `status` | — |
| GET | `/portal/orders/{id}` | `portal.orders.read` | Detail with timeline. Portal order responses never include `holdReasons`, discount-cap or credit details; `ON_HOLD` is shown as "Under review" (D50) | — |
| POST | `/portal/orders/{id}/cancel` | `portal.orders.create` | Cancel while `SUBMITTED`/`ON_HOLD` | Opt |
| POST | `/portal/orders/{id}/reorder` | `portal.cart.manage` | Copy lines into cart at current prices | — |
| GET | `/portal/account` | `portal.account.read` | Balance, credit limit, available credit, recent entries | — |
| GET | `/portal/invoices` | `portal.account.read` | Delivery invoices (`INVOICE` entries) | — |
| GET | `/portal/payments` | `portal.account.read` | Own payments | — |
| POST | `/portal/payments` | `portal.payments.submit` | Submit reference `{amount, method, reference, paidOn}` → `PENDING_VERIFICATION` | **Req** |
| GET | `/portal/returns` | `portal.returns.request` | Own returns | — |
| POST | `/portal/returns` | `portal.returns.request` | Request a return (same rules as 6.14) within `returnWindowDays` of delivery (default 7, D50), else `422 RETURN_WINDOW_EXPIRED` | **Req** |
| GET | `/portal/notifications` | authenticated (portal) | Own notifications | — |

Portal tokens calling any staff path, and staff tokens calling `/portal/*`, receive `404` (path not served on that host) or `401 AUTH_TOKEN_INVALID` (wrong audience).

### 6.18 Platform (`console.example.com`)

| Method | Path | Permission | Description | Idem |
|---|---|---|---|---|
| POST | `/platform/auth/login` | anonymous | Email + password + TOTP | — |
| POST | `/platform/auth/refresh`, `/logout` | cookie + CSRF | As 3.7, on console host | — |
| GET | `/platform/tenants` | `platform.tenants.read` | List; filters `status`, `region`, `cell`, `q` | — |
| POST | `/platform/tenants` | `platform.tenants.manage` | Create `{slug, name, country, plan, ownerEmail, ownerName}` → 202, tenant `PROVISIONING` in its cell, first Owner invited | **Req** |
| GET | `/platform/tenants/{id}` | `platform.tenants.read` | Directory record, status, usage counters | — |
| PATCH | `/platform/tenants/{id}` | `platform.tenants.manage` | Plan, limits, SMS cap | — |
| POST | `/platform/tenants/{id}/suspend`, `/reactivate` | `platform.tenants.manage` | Suspend (all tenant sessions revoked) / reactivate, reason required | Opt |

Platform admins have no access to tenant business data through the API.

---

## 7. Detailed examples

Host `acme.app.example.com` unless stated. Ids shortened where repetition adds nothing.

### 7.1 Create order with discount and free goods

Products: Mango Juice 250 ml (`CASE` = 24 pcs, case price 600.00 BDT; rule *Buy 10 cases get 1 free*), Cream Biscuit (`CASE` = 12 packs, 480.00 BDT; rule *3% on category Biscuits*). The sales rep adds a 2% manual discount on the biscuits (tenant cap 5%).

```http
POST /api/v1/orders
Authorization: Bearer eyJhbGciOiJFUzI1NiIs...
Idempotency-Key: 0193e0d2-4a00-7b00-8c00-1d2e3f405162
Origin: https://acme.app.example.com
Content-Type: application/json

{
  "retailerId": "0193e0b7-1111-7aaa-9bbb-000000000001",
  "warehouseId": "0193e0a9-3333-7aaa-9bbb-000000000001",
  "note": "Deliver before noon",
  "lines": [
    { "productId": "0193e011-aaaa-7000-8000-000000000001", "unitId": "0193e012-aaaa-7000-8000-000000000001", "quantity": 10 },
    { "productId": "0193e011-aaaa-7000-8000-000000000002", "unitId": "0193e012-aaaa-7000-8000-000000000002", "quantity": 5, "manualDiscountBps": 200 }
  ],
  "submit": false
}
```

```http
HTTP/1.1 201 Created
Location: /api/v1/orders/0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a
ETag: "1"
```

```json
{
  "id": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a",
  "orderNo": "SO-000123",
  "status": "DRAFT",
  "source": "STAFF",
  "retailer": { "id": "0193e0b7-1111-7aaa-9bbb-000000000001", "code": "R-0042", "name": "Rahim Store" },
  "warehouseId": "0193e0a9-3333-7aaa-9bbb-000000000001",
  "routeId": "0193e0a8-4444-7aaa-9bbb-000000000001",
  "lines": [
    {
      "id": "0193e0d2-6000-7000-8000-000000000001",
      "lineNo": 1,
      "productId": "0193e011-aaaa-7000-8000-000000000001",
      "sku": "MJ-250",
      "productName": "Mango Juice 250 ml",
      "unitId": "0193e012-aaaa-7000-8000-000000000001",
      "unitName": "CASE",
      "quantity": 10,
      "quantityBase": 240,
      "unitPrice": { "amountMinor": 60000, "currency": "BDT" },
      "grossAmount": { "amountMinor": 600000, "currency": "BDT" },
      "discountRule": { "id": "0193e020-0000-7000-8000-000000000007", "type": "BUY_X_GET_Y", "name": "Buy 10 cases get 1" },
      "ruleDiscount": { "amountMinor": 0, "currency": "BDT" },
      "manualDiscountBps": 0,
      "manualDiscount": { "amountMinor": 0, "currency": "BDT" },
      "netAmount": { "amountMinor": 600000, "currency": "BDT" },
      "taxCategory": "STANDARD",
      "taxRateBps": 1500,
      "taxAmount": { "amountMinor": 78261, "currency": "BDT" },
      "isFree": false,
      "parentLineId": null
    },
    {
      "id": "0193e0d2-6000-7000-8000-000000000002",
      "lineNo": 2,
      "productId": "0193e011-aaaa-7000-8000-000000000001",
      "sku": "MJ-250",
      "productName": "Mango Juice 250 ml",
      "unitId": "0193e012-aaaa-7000-8000-000000000001",
      "unitName": "CASE",
      "quantity": 1,
      "quantityBase": 24,
      "unitPrice": { "amountMinor": 0, "currency": "BDT" },
      "grossAmount": { "amountMinor": 0, "currency": "BDT" },
      "discountRule": { "id": "0193e020-0000-7000-8000-000000000007", "type": "BUY_X_GET_Y", "name": "Buy 10 cases get 1" },
      "netAmount": { "amountMinor": 0, "currency": "BDT" },
      "taxCategory": "STANDARD",
      "taxRateBps": 1500,
      "taxAmount": { "amountMinor": 0, "currency": "BDT" },
      "isFree": true,
      "parentLineId": "0193e0d2-6000-7000-8000-000000000001"
    },
    {
      "id": "0193e0d2-6000-7000-8000-000000000003",
      "lineNo": 3,
      "productId": "0193e011-aaaa-7000-8000-000000000002",
      "sku": "CB-12",
      "productName": "Cream Biscuit",
      "unitId": "0193e012-aaaa-7000-8000-000000000002",
      "unitName": "CASE",
      "quantity": 5,
      "quantityBase": 60,
      "unitPrice": { "amountMinor": 48000, "currency": "BDT" },
      "grossAmount": { "amountMinor": 240000, "currency": "BDT" },
      "discountRule": { "id": "0193e020-0000-7000-8000-000000000003", "type": "PERCENT", "name": "Biscuits 3%" },
      "ruleDiscount": { "amountMinor": 7200, "currency": "BDT" },
      "manualDiscountBps": 200,
      "manualDiscount": { "amountMinor": 4656, "currency": "BDT" },
      "netAmount": { "amountMinor": 228144, "currency": "BDT" },
      "taxCategory": "STANDARD",
      "taxRateBps": 1500,
      "taxAmount": { "amountMinor": 29758, "currency": "BDT" },
      "isFree": false,
      "parentLineId": null
    }
  ],
  "grossTotal": { "amountMinor": 840000, "currency": "BDT" },
  "discountTotal": { "amountMinor": 11856, "currency": "BDT" },
  "total": { "amountMinor": 828144, "currency": "BDT" },
  "pricesIncludeTax": true,
  "taxTotal": { "amountMinor": 108019, "currency": "BDT" },
  "holdReasons": [],
  "allowedActions": ["submit", "cancel", "edit"],
  "createdBy": "0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60",
  "createdAt": "2026-12-15T09:30:00Z",
  "updatedAt": "2026-12-15T09:30:00Z",
  "version": 1
}
```

Rules: free lines are generated by the server (clients cannot send `isFree`); tax is computed per line from the product's tax category and `tax_rates` (D34) — with `pricesIncludeTax = true` the tax is the included part, `net × rate / (10000 + rate)`, rounded half-up, and `total` is unchanged; the manual discount applies after the rule discount; free lines reserve stock like any line. A retry with the same key and body returns the same `201` body with `Idempotent-Replayed: true`.

### 7.2 Submit → ON_HOLD (credit limit)

```http
POST /api/v1/orders/0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a/submit
Idempotency-Key: 0193e0d3-0000-7000-8000-00000000a001
If-Match: "1"
```

```http
HTTP/1.1 200 OK
ETag: "3"
```

```json
{
  "id": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a",
  "orderNo": "SO-000123",
  "status": "ON_HOLD",
  "submittedAt": "2026-12-15T09:32:10Z",
  "holdReasons": [
    {
      "reason": "CREDIT_LIMIT",
      "detail": "Balance plus open orders plus this order exceeds the credit limit by 1,781.44 BDT.",
      "data": {
        "creditLimit": { "amountMinor": 5000000, "currency": "BDT" },
        "currentBalance": { "amountMinor": 3950000, "currency": "BDT" },
        "openOrdersValue": { "amountMinor": 400000, "currency": "BDT" },
        "orderValue": { "amountMinor": 828144, "currency": "BDT" },
        "excess": { "amountMinor": 178144, "currency": "BDT" }
      }
    }
  ],
  "allowedActions": ["approve", "reject", "cancel", "edit"],
  "version": 3
}
```

Other hold reasons: `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE` (`data.duplicateOfOrderId`). Hard failures (archived product, no price, blocked retailer, `STOCK_INSUFFICIENT` per D21) return `422` and the order stays `DRAFT`. Holders of `orders.approve` receive a notification; the creator of this order cannot approve it unless they are an Owner (D35).

### 7.3 Approve

```http
POST /api/v1/orders/0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a/approve
If-Match: "3"
Content-Type: application/json

{ "note": "Retailer promised payment on Thursday" }
```

```json
{
  "id": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a",
  "status": "ACCEPTED",
  "approvedBy": "0193e0a2-1234-7000-8000-000000000009",
  "approvedAt": "2026-12-15T10:05:00Z",
  "holdReasons": [],
  "reservations": [
    { "productId": "0193e011-aaaa-7000-8000-000000000001", "reservedBase": 264 },
    { "productId": "0193e011-aaaa-7000-8000-000000000002", "reservedBase": 60 }
  ],
  "pickTaskId": "0193e0e0-0000-7000-8000-000000000055",
  "allowedActions": ["cancel"],
  "version": 4
}
```

If the caller created the order and is not an Owner: `422 ORDER_SELF_APPROVAL`. If stock cannot be reserved: `422 STOCK_INSUFFICIENT` (5.6), order stays `ON_HOLD`. If the order changed: `412 VERSION_CONFLICT`. If already approved by someone else: `409 ORDER_INVALID_TRANSITION`.

### 7.4 Record pick with short-pick, then complete

```http
POST /api/v1/pick-tasks/0193e0e0-0000-7000-8000-000000000055/lines/0193e0e1-0000-7000-8000-000000000003/pick
Content-Type: application/json

{ "quantityPickedBase": 48, "shortReason": "NOT_FOUND_IN_LOCATION", "note": "Only 4 cases on shelf" }
```

```json
{
  "id": "0193e0e1-0000-7000-8000-000000000003",
  "orderLineId": "0193e0d2-6000-7000-8000-000000000003",
  "productId": "0193e011-aaaa-7000-8000-000000000002",
  "quantityToPickBase": 60,
  "quantityPickedBase": 48,
  "shortBase": 12,
  "shortReason": "NOT_FOUND_IN_LOCATION"
}
```

```http
POST /api/v1/pick-tasks/0193e0e0-0000-7000-8000-000000000055/complete
Content-Type: application/json

{ "packageCount": 12 }
```

```json
{
  "id": "0193e0e0-0000-7000-8000-000000000055",
  "status": "COMPLETED",
  "orderId": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a",
  "orderStatus": "PACKED",
  "stockMovements": [
    { "type": "RELEASE", "productId": "0193e011-aaaa-7000-8000-000000000002", "quantityBase": 12 }
  ],
  "discrepancies": [
    { "id": "0193e0f0-0000-7000-8000-000000000101", "type": "SHORT_PICK", "productId": "0193e011-aaaa-7000-8000-000000000002", "quantityBase": 12, "status": "OPEN" }
  ],
  "completedAt": "2026-12-15T11:20:00Z"
}
```

Lines not yet recorded when completing are rejected with `422 PICK_LINES_INCOMPLETE`. Prices are not re-evaluated after a short-pick; free quantities are recalculated at delivery (D25).

### 7.5 Plan and dispatch a trip

```http
POST /api/v1/delivery-trips
Idempotency-Key: 0193e0f5-0000-7000-8000-00000000b001
Content-Type: application/json

{
  "routeId": "0193e0a8-4444-7aaa-9bbb-000000000001",
  "driverId": "0193e0a2-5555-7000-8000-000000000021",
  "tripDate": "2026-12-16",
  "vehicleNote": "Pickup DHK-METRO-11-2233",
  "orderIds": ["0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a", "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b9f"]
}
```

```http
POST /api/v1/delivery-trips/0193e0f6-0000-7000-8000-000000000301/dispatch
If-Match: "2"
```

```json
{
  "id": "0193e0f6-0000-7000-8000-000000000301",
  "tripNo": "TR-000045",
  "status": "DISPATCHED",
  "tripDate": "2026-12-16",
  "routeId": "0193e0a8-4444-7aaa-9bbb-000000000001",
  "driverId": "0193e0a2-5555-7000-8000-000000000021",
  "dispatchedAt": "2026-12-16T03:15:00Z",
  "deliveries": [
    { "id": "0193e0f7-0000-7000-8000-000000000401", "orderId": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b8a", "orderStatus": "DISPATCHED", "status": "PENDING" },
    { "id": "0193e0f7-0000-7000-8000-000000000402", "orderId": "0193e0d2-5b1a-7c3e-8a10-3f2e1d0c9b9f", "orderStatus": "DISPATCHED", "status": "PENDING" }
  ],
  "version": 3
}
```

Dispatch is all-or-nothing: if any order is no longer `PACKED` (e.g. cancelled), the call fails with `409 TRIP_ORDER_NOT_PACKED` listing the order ids, and nothing is dispatched.

### 7.6 Offline delivery sync batch (mixed results)

The driver's PWA was offline for 40 minutes and queued four actions.

```http
POST /api/v1/deliveries/sync
Content-Type: application/json

{
  "deviceId": "pwa-6c1f0e2a",
  "actions": [
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c001",
      "sequence": 17,
      "type": "CONFIRM",
      "deliveryId": "0193e0f7-0000-7000-8000-000000000401",
      "occurredAt": "2026-12-16T05:02:11Z",
      "lines": [
        { "orderLineId": "0193e0d2-6000-7000-8000-000000000001", "deliveredBase": 240, "shortBase": 0, "refusedBase": 0 },
        { "orderLineId": "0193e0d2-6000-7000-8000-000000000002", "deliveredBase": 24, "shortBase": 0, "refusedBase": 0 },
        { "orderLineId": "0193e0d2-6000-7000-8000-000000000003", "deliveredBase": 36, "shortBase": 0, "refusedBase": 12, "reason": "DAMAGED_PACKAGING" }
      ],
      "receivedBy": "Rahim (owner)"
    },
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c002",
      "sequence": 18,
      "type": "FAIL",
      "deliveryId": "0193e0f7-0000-7000-8000-000000000402",
      "occurredAt": "2026-12-16T05:31:40Z",
      "reason": "SHOP_CLOSED"
    },
    {
      "idempotencyKey": "0193e0ff-0000-7000-8000-00000000c000",
      "sequence": 16,
      "type": "CONFIRM",
      "deliveryId": "0193e0f7-0000-7000-8000-000000000399",
      "occurredAt": "2026-12-16T04:40:03Z",
      "lines": [ { "orderLineId": "0193e0c9-6000-7000-8000-000000000001", "deliveredBase": 48, "shortBase": 0, "refusedBase": 0 } ]
    },
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c003",
      "sequence": 19,
      "type": "CONFIRM",
      "deliveryId": "0193e0f7-0000-7000-8000-000000000410",
      "occurredAt": "2026-12-16T05:40:00Z",
      "lines": [ { "orderLineId": "0193e0c8-6000-7000-8000-000000000004", "deliveredBase": 12, "shortBase": 0, "refusedBase": 0 } ]
    }
  ]
}
```

```http
HTTP/1.1 200 OK
```

```json
{
  "receivedAt": "2026-12-16T05:45:12Z",
  "results": [
    {
      "idempotencyKey": "0193e0ff-0000-7000-8000-00000000c000",
      "outcome": "DUPLICATE",
      "httpStatus": 200,
      "delivery": { "id": "0193e0f7-0000-7000-8000-000000000399", "status": "DELIVERED", "version": 3 }
    },
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c001",
      "outcome": "APPLIED",
      "httpStatus": 200,
      "delivery": { "id": "0193e0f7-0000-7000-8000-000000000401", "status": "PARTIALLY_DELIVERED", "version": 2 },
      "orderStatus": "PARTIALLY_DELIVERED",
      "invoice": { "entryId": "0193e110-0000-7000-8000-000000000001", "invoiceNo": "DI-000310", "amount": { "amountMinor": 736886, "currency": "BDT" } }
    },
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c002",
      "outcome": "APPLIED",
      "httpStatus": 200,
      "delivery": { "id": "0193e0f7-0000-7000-8000-000000000402", "status": "FAILED", "version": 2 },
      "orderStatus": "DELIVERY_FAILED"
    },
    {
      "idempotencyKey": "0193e100-0000-7000-8000-00000000c003",
      "outcome": "REJECTED",
      "httpStatus": 409,
      "problem": {
        "type": "https://api.example.com/problems/delivery-reassigned",
        "title": "Delivery is no longer assigned to you",
        "status": 409,
        "code": "DELIVERY_NOT_ASSIGNED",
        "detail": "The warehouse manager moved this delivery to trip TR-000046."
      },
      "serverState": { "id": "0193e0f7-0000-7000-8000-000000000410", "status": "PENDING", "tripId": "0193e0f6-0000-7000-8000-000000000302" }
    }
  ]
}
```

Semantics:
- Actions are applied **in `occurredAt` order per delivery** (ties by `sequence`), each in its own transaction; results are returned in applied order. The batch returns `200` whenever the batch itself is valid; per-action outcomes are `APPLIED`, `DUPLICATE` (key seen before with the same payload, original result returned) or `REJECTED` (with `problem` and `serverState`; the PWA drops the action and shows the driver a notice).
- A key reused with a different payload is `REJECTED` with `IDEMPOTENCY_KEY_REUSED`.
- Transient server errors for an action yield `outcome: "RETRY"` and the client keeps it queued.
- Invoice value in the example: juice 600,000 + free 0 + biscuits 228,144 × 36 / 60 = 136,886 (rounded half-up per line) = 736,886 minor (7,368.86 BDT). The 12 short-picked biscuit packs were released at packing; the 12 refused packs are expected back at check-in. Ten paid juice cases were delivered, so the free case stands (D25).
- A `RETURN` action has the same shape as `POST /deliveries/{id}/returns` and yields `APPLIED` with the new `returnId`; a `COLLECT` action yields `APPLIED` with the new `paymentId` (`PENDING_VERIFICATION`).
- Batch invalid as a whole (more than 100 actions, malformed JSON, wrong audience): ordinary `400`/`401`.

### 7.7 Record payment (Accountant) and verify a portal payment

Accountant records a cash payment collected at the office:

```http
POST /api/v1/payments
Idempotency-Key: 0193e120-0000-7000-8000-00000000d001
Content-Type: application/json

{
  "retailerId": "0193e0b7-1111-7aaa-9bbb-000000000001",
  "amount": { "amountMinor": 500000, "currency": "BDT" },
  "method": "CASH",
  "reference": "Receipt book 14, no. 233",
  "paidOn": "2026-12-16",
  "note": null
}
```

```http
HTTP/1.1 201 Created
Location: /api/v1/payments/0193e121-0000-7000-8000-000000000001
```

```json
{
  "id": "0193e121-0000-7000-8000-000000000001",
  "retailerId": "0193e0b7-1111-7aaa-9bbb-000000000001",
  "source": "OFFICE",
  "status": "VERIFIED",
  "amount": { "amountMinor": 500000, "currency": "BDT" },
  "method": "CASH",
  "paidOn": "2026-12-16",
  "receivableEntryId": "0193e122-0000-7000-8000-000000000001",
  "balanceAfter": { "amountMinor": 4186886, "currency": "BDT" },
  "recordedBy": "0193e0a2-7777-7000-8000-000000000031",
  "createdAt": "2026-12-16T08:10:00Z",
  "version": 1
}
```

Retailer submits a mobile-wallet reference on `acme.shop.example.com`:

```http
POST /api/v1/portal/payments
Idempotency-Key: 0193e130-0000-7000-8000-00000000e001
Content-Type: application/json

{ "amount": { "amountMinor": 300000, "currency": "BDT" }, "method": "MOBILE_WALLET", "reference": "TXN 9KD72HQ4", "paidOn": "2026-12-16" }
```

Response `201` with `"status": "PENDING_VERIFICATION"` and no ledger entry. The Accountant then verifies:

```http
POST /api/v1/payments/0193e131-0000-7000-8000-000000000001/verify
If-Match: "1"
Content-Type: application/json

{ "note": "Matched in wallet statement 16 Dec" }
```

```json
{
  "id": "0193e131-0000-7000-8000-000000000001",
  "source": "PORTAL",
  "status": "VERIFIED",
  "amount": { "amountMinor": 300000, "currency": "BDT" },
  "verifiedBy": "0193e0a2-7777-7000-8000-000000000031",
  "verifiedAt": "2026-12-16T09:00:00Z",
  "receivableEntryId": "0193e132-0000-7000-8000-000000000001",
  "balanceAfter": { "amountMinor": 3886886, "currency": "BDT" },
  "version": 2
}
```

A driver's cash collection (`POST /payments/collections`, `method: CASH`) follows the same path: created `PENDING_VERIFICATION` with `source: FIELD` and `collectedBy`, verified by the Accountant when the cash is handed over (D32). Verifying twice: `409 PAYMENT_INVALID_TRANSITION`. Duplicate reference for the same retailer and method within 30 days: `201` with warning `POSSIBLE_DUPLICATE_PAYMENT` (`data.possibleDuplicateOf`), also shown to the Accountant at verification.

### 7.8 Retailer OTP login

```http
POST /api/v1/portal/auth/otp/request
Host: acme.shop.example.com
Origin: https://acme.shop.example.com
Content-Type: application/json

{ "phone": "+8801711000000" }
```

```http
HTTP/1.1 202 Accepted

{ "challengeId": "0193e140-0000-7000-8000-000000000001", "expiresAt": "2026-12-16T09:05:00Z", "resendAvailableAt": "2026-12-16T09:01:00Z", "codeLength": 6 }
```

```http
POST /api/v1/portal/auth/otp/verify
Content-Type: application/json

{ "challengeId": "0193e140-0000-7000-8000-000000000001", "code": "482913" }
```

```http
HTTP/1.1 200 OK
Set-Cookie: __Host-rt=Q2x...; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=2592000
Set-Cookie: __Host-csrf=b7e1...; Path=/; Secure; SameSite=Strict; Max-Age=2592000
Cache-Control: no-store

{
  "accessToken": "eyJhbGciOiJFUzI1NiIsImtpZCI6ImFwczEtYzEtMjAyNi0xMiJ9...",
  "tokenType": "Bearer",
  "expiresIn": 600,
  "user": { "id": "0193e0b8-0000-7000-8000-000000000001", "name": "Rahim", "phone": "+8801711000000", "language": "bn" },
  "retailer": { "id": "0193e0b7-1111-7aaa-9bbb-000000000001", "code": "R-0042", "name": "Rahim Store" }
}
```

Wrong code:

```json
{
  "type": "https://api.example.com/problems/otp-invalid",
  "title": "The code is not correct",
  "status": 401,
  "code": "OTP_INVALID",
  "requestId": "c0ffee0123456789",
  "data": { "attemptsRemaining": 3 }
}
```

---

## 8. Error code catalogue

`code` values are stable within `v1`. New codes may be added; clients treat unknown codes by HTTP status.

### 8.1 Generic

| Code | Status | Meaning |
|---|---|---|
| `VALIDATION_FAILED` | 400 | Field validation failed; see `errors[]` |
| `INVALID_CURSOR` | 400 | Cursor malformed, expired or used with different filters/sort |
| `INVALID_SORT_FIELD` | 400 | Sort field not allow-listed |
| `IDEMPOTENCY_KEY_REQUIRED` | 400 | Endpoint requires `Idempotency-Key` |
| `PERMISSION_DENIED` | 403 | Caller lacks the permission for this operation |
| `NOT_FOUND` | 404 | Resource does not exist or is outside the caller's tenant/scope |
| `TENANT_NOT_FOUND` | 404 | Unknown tenant subdomain |
| `TENANT_SUSPENDED` | 403 | Tenant suspended |
| `CONFLICT_DUPLICATE` | 409 | Unique value already used (`data.field`: `sku`, `barcode`, `code`, `phone`, `email`) |
| `IDEMPOTENCY_REQUEST_IN_PROGRESS` | 409 | Same key still processing |
| `VERSION_CONFLICT` | 412 | `If-Match` does not match current version |
| `PRECONDITION_REQUIRED` | 428 | `If-Match` missing on PUT/PATCH |
| `IDEMPOTENCY_KEY_REUSED` | 422 | Same key with a different request body |
| `RESOURCE_ARCHIVED` | 422 | Referenced record is archived |
| `PLAN_LIMIT_REACHED` | 422 | Tenant plan limit (users, warehouses) reached |
| `PAYLOAD_TOO_LARGE` | 413 | Body or file too large |
| `RATE_LIMITED` | 429 | Rate limit exceeded; `Retry-After` |
| `INTERNAL_ERROR` | 500 | Unexpected error |
| `SERVICE_UNAVAILABLE` | 503 | Dependency or maintenance |

### 8.2 Authentication and identity

| Code | Status | Meaning |
|---|---|---|
| `AUTH_REQUIRED` | 401 | No credentials |
| `AUTH_TOKEN_EXPIRED` | 401 | Access token expired |
| `AUTH_TOKEN_INVALID` | 401 | Invalid, revoked or wrong-audience token |
| `AUTH_INVALID_CREDENTIALS` | 401 | Wrong email or password |
| `AUTH_ACCOUNT_LOCKED` | 423 | Too many failures; `Retry-After` |
| `AUTH_ACCOUNT_DISABLED` | 403 | User deactivated |
| `AUTH_MFA_REQUIRED` / `AUTH_MFA_INVALID` | 401 | Platform admin TOTP missing / wrong |
| `AUTH_REFRESH_INVALID` | 401 | Refresh token missing, unknown or expired |
| `AUTH_REFRESH_REUSED` | 401 | Rotated refresh token reused; family revoked |
| `TENANT_MISMATCH` | 401 | Token tenant differs from request host |
| `CSRF_TOKEN_INVALID` | 403 | CSRF header missing or wrong |
| `ORIGIN_NOT_ALLOWED` | 403 | Origin not the tenant's origin |
| `OTP_INVALID` | 401 | Wrong code; `data.attemptsRemaining` |
| `OTP_EXPIRED` | 410 | Code older than 5 minutes or already used |
| `OTP_TOO_MANY_ATTEMPTS` | 429 | 5 wrong attempts; request a new code |
| `OTP_RESEND_TOO_SOON` | 429 | Resend within 60 s |
| `OTP_RATE_LIMITED` | 429 | Per-phone or per-IP OTP limit |
| `OTP_DAILY_CAP_REACHED` | 429 | Tenant daily SMS cap reached; one-time codes stop at 100% (dispatch SMS already stopped at 90%, D51) |
| `AUTH_LOGIN_METHOD_MISMATCH` | — (internal) | Logged only; clients see `AUTH_INVALID_CREDENTIALS` |
| `SMS_DELIVERY_FAILED` | 503 | Both SMS providers failed |
| `INVITATION_INVALID` | 400 | Unknown or revoked invitation token |
| `INVITATION_EXPIRED` | 410 | Invitation expired or already accepted |
| `PASSWORD_RESET_TOKEN_INVALID` | 410 | Reset token unknown, used or expired |
| `PASSWORD_POLICY_VIOLATION` | 400 | Too short or breached password |
| `LAST_OWNER` | 422 | Cannot remove or deactivate the last Owner |

### 8.3 Catalogue, pricing, imports

| Code | Status | Meaning |
|---|---|---|
| `CATEGORY_DEPTH_EXCEEDED` | 422 | Categories allow two levels only |
| `CATEGORY_IN_USE` | 409 | Category has active products |
| `UNIT_IN_USE` | 409 | Unit factor cannot change after use |
| `PRICE_NOT_FOUND` | 422 | No price for product/unit in retailer or default list |
| `DISCOUNT_RULE_INVALID` | 422 | Inconsistent rule (e.g. `BUY_X_GET_Y` on category, `validTo` < `validFrom`) |
| `IMPORT_NOT_CANCELLABLE` | 409 | Import job already finished |
| `EXPORT_EXPIRED` | 410 | Export file deleted after 7 days |
| `IMPORT_VALIDATION_FAILED` | 422 | Job failed validation; see error report (job status, not HTTP, in async flow) |
| `IMPORT_TYPE_NOT_ALLOWED` | 403 | Caller lacks the permission for this import type |
| `OPENING_IMPORT_ALREADY_APPLIED` | 422 | Opening stock/balance already posted for the key |
| `OPENING_IMPORT_AFTER_GO_LIVE` | 422 | Opening stock/balance imports are not allowed after `goLiveDate` (D36) |
| `TAX_RATE_IN_USE` | 409 | Tax rate referenced by active products |
| `ROUTE_IN_USE` | 409 | Route still has active retailers (archive refused) |
| `WAREHOUSE_HAS_STOCK` | 409 | Warehouse still holds stock (archive refused) |
| `PRICE_LIST_IN_USE` | 409 | Price list is the default, or is used by retailers or discount rules (archive refused) |

### 8.4 Orders

| Code | Status | Meaning |
|---|---|---|
| `ORDER_INVALID_TRANSITION` | 409 | Action not allowed in current state; `data.currentStatus`, `data.allowedActions` |
| `ORDER_NOT_EDITABLE` | 409 | Edit outside `DRAFT`/`SUBMITTED`/`ON_HOLD` |
| `ORDER_EMPTY` | 422 | No lines |
| `ORDER_PRODUCT_INACTIVE` | 422 | Line references archived product or unit |
| `ORDER_RETAILER_BLOCKED` | 422 | Retailer blocked or archived |
| `ORDER_REASON_REQUIRED` | 400 | Reject/cancel requires a reason |
| `ORDER_MANUAL_DISCOUNT_NOT_ALLOWED` | 403 | Retailer users cannot set manual discounts |
| `ORDER_SELF_APPROVAL` | 422 | Approver created the order and is not an Owner (D35) |
| `ORDER_DELIVERY_RETURN_PENDING` | 409 | Reschedule before the trip was checked in |
| `CART_VERSION_CONFLICT` | 412 | Cart changed since `cartVersion` |
| `CART_EMPTY` | 422 | Placing an empty cart |

**Hold reasons** are not errors: they are values of `holdReasons[].reason` on an `ON_HOLD` order (column `hold_reasons`, see 8.7): `CREDIT_LIMIT` (D4, D22), `DISCOUNT_CAP` (D3), `POSSIBLE_DUPLICATE` (D23). Order list filter: `?holdReason=`.

### 8.5 Stock, picking, delivery, returns

| Code | Status | Meaning |
|---|---|---|
| `STOCK_INSUFFICIENT` | 422 | Not enough available stock at submit (no backorders, D21), approve, reschedule or adjustment; per-line `errors[]` with `availableBase` |
| `ADJUSTMENT_SELF_APPROVAL` | 422 | Approver is the requester and another user holds `stock.adjust.approve` (D45) |
| `ADJUSTMENT_INVALID_TRANSITION` | 409 | Adjustment not `PENDING` |
| `RECEIPT_INVALID` | 422 | Receipt line quantity ≤ 0 or unit mismatch |
| `PICK_TASK_INVALID_TRANSITION` | 409 | Start/complete in wrong state |
| `PICK_QUANTITY_EXCEEDS_REQUIRED` | 422 | Picked more than required |
| `PICK_LINES_INCOMPLETE` | 422 | Completing with unrecorded lines |
| `PICK_NOTHING_PICKED` | 422 | Completing a task where every line was picked as zero; cancel the order instead |
| `TRIP_INVALID_TRANSITION` | 409 | Trip action in wrong state |
| `TRIP_ORDER_NOT_PACKED` | 409 | Order on trip is not `PACKED` |
| `TRIP_ORDER_ROUTE_MISMATCH` | 422 | Order's retailer is on another route |
| `TRIP_ORDER_WAREHOUSE_MISMATCH` | 422 | Order is packed in another warehouse than the route's |
| `TRIP_ORDER_ALREADY_PLANNED` | 409 | Order is already a pending stop on another trip |
| `TRIP_EMPTY` | 422 | Dispatching a trip with no orders |
| `DELIVERIES_UNRESOLVED` | 409 | Marking a trip returned with `PENDING` deliveries |
| `TRIP_CHECK_IN_INCOMPLETE` | 422 | Check-in omits an expected product or collected return |
| `DELIVERY_INVALID_TRANSITION` | 409 | Delivery already resolved (server state wins) |
| `DELIVERY_NOT_ASSIGNED` | 409 | Delivery moved to another trip or driver |
| `DELIVERY_QUANTITY_MISMATCH` | 422 | delivered + short + refused ≠ dispatched |
| `SYNC_BATCH_TOO_LARGE` | 400 | More than 100 actions |
| `RETURN_QUANTITY_EXCEEDS_DELIVERED` | 422 | Return exceeds delivered minus returned |
| `RETURN_ORDER_NOT_DELIVERED` | 422 | Order not in a delivered state |
| `RETURN_INVALID_TRANSITION` | 409 | Return action in wrong state (e.g. receive before approve) |
| `RETURN_SELF_APPROVAL` | 422 | Requester deciding their own return while another approver exists (D45) |
| `PAYMENT_SELF_VERIFICATION` | 422 | The person who collected or submitted a payment tried to verify it; someone else must |
| `EXPORT_NOT_READY` | 409 | The export file is requested before the job is `COMPLETED` |
| `ONBOARDING_INCOMPLETE` | 409 | Go-live attempted while required setup steps are not done (`data.missingSteps`) |
| `STOCK_COUNT_INVALID_TRANSITION` | 409 | The stock count is not in a state that allows this action |
| `INVITATION_NOT_PENDING` | 409 | The invitation was already accepted, revoked or expired |
| `ORDER_NO_PRICE` | 422 | A product on the order has no price in the retailer's price list |
| `METHOD_NOT_ALLOWED` | 405 | The HTTP method is not supported on this path |
| `UNSUPPORTED_MEDIA_TYPE` | 415 | The request body is not a supported media type |
| `RETURN_WINDOW_EXPIRED` | 422 | Portal return requested more than `returnWindowDays` after delivery (D50) |
| `STOCK_COUNT_INVALID` | 422 | Duplicate product in a count or negative counted quantity |
| `DISCREPANCY_ALREADY_RESOLVED` | 409 | Discrepancy not `OPEN` |

### 8.6 Receivables

| Code | Status | Meaning |
|---|---|---|
| `PAYMENT_INVALID_TRANSITION` | 409 | Verify/reject on a non-pending payment |
| `PAYMENT_AMOUNT_INVALID` | 422 | Amount ≤ 0 or wrong currency |
| `PAYMENT_METHOD_NOT_ALLOWED` | 422 | Field collections accept only `CASH` or `CHEQUE` |
| `RECEIVABLE_ADJUSTMENT_SELF_APPROVAL` | 422 | Requester approving own adjustment while another user holds `receivables.adjust.approve` (D45) |
| `RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION` | 409 | Adjustment not `PENDING` |
| `CURRENCY_MISMATCH` | 422 | Money currency differs from tenant currency |

### 8.7 Field validation codes, warnings and hold reasons

Field-level codes appear in `errors[].code` under `VALIDATION_FAILED`:

| Code | Meaning |
|---|---|
| `REQUIRED` | Field missing |
| `INVALID_FORMAT` | Wrong format (UUID, date, enum value) |
| `MIN_VALUE` / `MAX_VALUE` | Number out of range |
| `MAX_LENGTH` | Text too long |
| `PHONE_INVALID` | Not a valid E.164 number |
| `EMAIL_INVALID` | Not a valid email address |
| `UNKNOWN_FIELD` | Property not in the schema (including `tenantId`) |

Warning codes appear in `warnings[].code` on successful responses:

| Code | Meaning |
|---|---|
| `FREE_GOODS_REDUCED` | A free-goods line was reduced to available stock at submit (`data.requestedBase`, `data.allocatedBase`, D48) |
| `CLOCK_SKEW_SUSPECTED` | Offline action `occurredAt` more than 5 minutes in the future (5.12) |
| `POSSIBLE_DUPLICATE_PAYMENT` | Same retailer, method and reference within 30 days (`data.possibleDuplicateOf`) |

Hold reasons (`holdReasons[]`, column `orders.hold_reasons text[]`, D40, D57): `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`. Never returned on portal endpoints (D50).

---

## 9. Webhooks, events and performance

### 9.1 Webhooks and events (post-MVP outline)

Not built in the MVP. Domain events are already written to `outbox_events` in the same transaction as the change (D13 `outbox_relay`), so webhooks can be added without touching business code.

- Event names: `order.submitted`, `order.accepted`, `order.on_hold`, `order.rejected`, `order.cancelled`, `order.dispatched`, `order.delivered`, `order.partially_delivered`, `order.delivery_failed`, `payment.verified`, `return.approved`, `stock.low`.
- Envelope: `{ id, type, occurredAt, tenantId, data: { <resource snapshot as in the API> } }`; consumers dedupe by `id`.
- Delivery: HTTPS POST to tenant-registered endpoints (`/webhook-endpoints` resource), signed per the Standard Webhooks scheme (`webhook-id`, `webhook-timestamp`, `webhook-signature` HMAC-SHA256), retries with exponential backoff for 24 h, then dead-letter visible to the tenant.
- Inbound webhooks (SMS delivery reports, later WhatsApp and payment gateways) are verified, deduplicated and processed asynchronously.

### 9.2 Performance budgets

Per D17, measured server-side at the load balancer at planned peak (k6 load tests in CI on the 100-tenant staging dataset; 2x peak before launch):

| Class | p95 | p99 | Examples |
|---|---|---|---|
| Reads | < 300 ms | < 800 ms | Lists, details, catalogue, balances |
| Writes | < 500 ms | < 1,200 ms | Create/submit/approve order, pick, dispatch, payment |
| Sync batch | < 500 ms per 10 actions | < 2 s | `POST /deliveries/sync` |
| Auth | < 500 ms | < 1 s | Login includes Argon2id cost; OTP excludes SMS provider latency (sent after commit) |
| Dashboard | < 300 ms | — | Served from 60 s cache |
| Async jobs | 202 in < 300 ms | — | Imports: 10,000 rows < 2 min |

Supporting rules: no endpoint returns unbounded lists; N+1 checks in integration tests; responses gzip/brotli compressed; portal catalogue supports `ETag`/`304` and `Cache-Control: private, max-age=60`; slow-query logging above 200 ms; SLO burn-rate alerts on these budgets.
