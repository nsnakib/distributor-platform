| | |
|---|---|
| **Status** | Draft. Desk review of the code and infrastructure files only. No dynamic test, scanner or penetration test has been run |
| **Owner** | Security owner (to be named) with the backend lead |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Security Review: OWASP ASVS 4.0.3 Level 2 (PQ-9.04)

Related: [System Architecture](../architecture/system-architecture.md) section 11 · [ADR 0013](../adr/0013-session-cookies-and-csrf.md) · [Go / no-go checklist](go-no-go-checklist.md) · [Runbooks](runbooks.md) · [Observability](../../../infra/observability/README.md)

## 1. Scope and method

- **What was reviewed:** the backend source in `backend/src/main`, the OpenAPI contract, SQL migrations and bootstrap, the Terraform for the cell, and the frontend deploy headers. Findings were checked by reading and searching the code; evidence paths are relative to `backend/src/main/java/com/distributor/platform/` unless they start with another top-level folder.
- **What was not done:** running the application, dynamic testing, dependency or image scanning, secret scanning, reviewing the React code, reviewing infrastructure that does not exist yet (edge, WAF, logging pipeline), and the external penetration test (section 5).
- **Granularity:** ASVS 4.0.3 has about 280 Level 2 requirements. Rows below group neighbouring requirements of one chapter and list the ids; each group status is the **weakest** member (a group is `Met` only if every member was found met). The original ASVS text is authoritative where a summary here is ambiguous.
- **Status legend:** **Met** = verified in code or configuration. **Partially** = some of the requirement is met or it is met by design but not verified at runtime. **Gap** = not met. **Not yet verified** = not inspected. **n/a** = not applicable.
- **Level 2 sign-off requires:** every row Met or a signed risk acceptance; the penetration test with no open high or critical findings; clean dependency, image and secret scans (project plan Sprint 9 exit, gate G4).

## 2. Summary

| Chapter | Met | Partially | Gap | Not yet verified | n/a |
|---|---|---|---|---|---|
| V1 Architecture, design and threat modelling | 5 | 6 | 2 | 0 | 0 |
| V2 Authentication | 6 | 5 | 3 | 2 | 0 |
| V3 Session management | 6 | 0 | 3 | 0 | 0 |
| V4 Access control | 5 | 1 | 0 | 0 | 0 |
| V5 Validation, sanitisation and encoding | 4 | 2 | 0 | 0 | 0 |
| V6 Stored cryptography | 3 | 1 | 0 | 0 | 0 |
| V7 Error handling and logging | 1 | 3 | 0 | 0 | 0 |
| V8 Data protection | 0 | 3 | 0 | 0 | 0 |
| V9 Communications | 1 | 1 | 0 | 0 | 0 |
| V10 Malicious code | 1 | 0 | 2 | 0 | 0 |
| V11 Business logic | 1 | 0 | 0 | 0 | 0 |
| V12 Files and resources | 0 | 4 | 0 | 0 | 0 |
| V13 API and web service | 1 | 1 | 0 | 0 | 1 |
| V14 Configuration | 1 | 3 | 1 | 0 | 0 |
| **Total rows** | **35** | **30** | **11** | **2** | **1** |
No chapter is complete. The rows with Gap or Partially in chapters V2, V3, V10 and V14 and the gaps in section 4 must be closed or formally accepted before gate G4.

## 3. Checklist by chapter

### V1 Architecture, design and threat modelling

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 1.1.1 | Secure SDLC addressing security in all stages | Design docs, ADRs, definition of done with isolation tests and audit; but no CI, branch protection or PR security checklist exists yet (PQ-0.x not done; workspace is not a git repository) | Partially | `docs/engineering/engineering-standards.md`, `PROGRESS.md` PQ-0.01..0.03 not started |
| 1.1.2 | Threat modelling for every design change | STRIDE table for the platform; no per-feature threat models | Partially | `docs/architecture/system-architecture.md` section 11 |
| 1.1.4 | Trust boundaries, components and data flows documented | Cell, tenant, role and edge layers described; context and cell diagrams | Met | `system-architecture.md` sections 3, 11 |
| 1.2.1-1.2.4 | Component accounts, authenticated comms, single vetted auth mechanism | Separate DB roles (app, migrator, outbox_relay, maintenance, platform_console: NOSUPERUSER NOBYPASSRLS); one auth stack for staff/retailers; separate platform admin mechanism and key set | Met | `database/bootstrap/cell-roles.sql` lines 22-26; `auth/api/AuthController.java`; `console/api/PlatformController.java` |
| 1.4.1-1.4.5 | Access control enforced at trusted layer, single mechanism, attribute/feature based | Method security on application services; role to permission map; data scopes (warehouse, route, trip) | Met | `common/security/SecurityConfig.java` (`@EnableMethodSecurity`), `Permissions.java`, `DataScopes.java`; 224 `hasAuthority`/`@PreAuthorize` uses |
| 1.5.x | Input and output requirements documented; validation on a trusted layer | OpenAPI is the contract (additionalProperties false, patterns, limits); Jackson rejects unknown fields; Bean Validation on controllers | Met | `backend/src/main/resources/openapi/api-v1.yaml`; `application.yml` `fail-on-unknown-properties: true` |
| 1.6.1-1.6.2 | Cryptographic key management policy; keys in a vault/KMS | Per-cell KMS keys for DB and buckets (Terraform); secrets in Secrets Manager; no written key policy, no rotation tooling for TOTP key | Partially | `infra/terraform/modules/cell-database/main.tf`, `infra/terraform/cell/storage.tf`, `secrets.tf`; runbooks.md section 10 |
| 1.7.1-1.7.2 | Common log format; logs sent to a remote system | JSON (logstash) logs with trace_id/request_id/tenant_id are written to stdout/CloudWatch; no central pipeline, no tamper protection, no log alerting yet | Partially | `application.yml` `logging.structured.format`; `infra/terraform/cell/compute.tf` log group |
| 1.8.1-1.8.2 | Sensitive data classified; protection levels defined | Personal data and no-personal-data-in-logs rule exist in the architecture; no formal data classification document | Partially | `system-architecture.md` section 11 ('Data' row) |
| 1.9.1-1.9.2 | Communications between components encrypted | ALB TLS 1.3 policy, DB `rds.force_ssl=1` and JDBC `sslmode=require`; SMS gateway URLs and SMTP transport security are configuration (SMTP TLS not configured) | Partially | `infra/terraform/cell/compute.tf`, `modules/cell-database/main.tf` parameter group; `application.yml` mail block |
| 1.10.1 | Source control with change tickets | Not in place: workspace is not a git repository; GitHub repository planned (PQ-0.01) | Gap | `PROGRESS.md` note |
| 1.11.1-1.11.3 | Business logic flows documented; high-value flows resist race conditions | Business rules BR-xxx in PRD; stock reservation and credit check serialised in the database; concurrency tests | Met | `database/scripts/concurrency.sh`, `database/tests/concurrency/`, PRD section 5 |
| 1.14.1-1.14.6 | Build pipeline: pinned versions, outdated component warnings, hardened deployment | Version catalog pins versions; image pinned by digest in Terraform; no pipeline, no outdated-dependency check, no image scan | Gap | `backend/gradle/libs.versions.toml`; no `.github/` or CI file in the workspace |

### V2 Authentication

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 2.1.1 | Passwords at least 12 characters | Minimum is 10 characters (API design 3.8) | Gap | `auth/application/PasswordPolicy.java` `MIN_LENGTH = 10`; ASVS 4.0.3 requires 12 |
| 2.1.2-2.1.4 | Allow 64+ characters, no truncation, any printable Unicode and spaces | Max 200 code points, validated by code point count; passwords are hashed whole | Met | `PasswordPolicy.java` `MAX_LENGTH = 200` |
| 2.1.5-2.1.6 | Users can change password with current and new password | `POST /auth/password/change` requires `currentPassword` and `newPassword`; revokes other sessions | Met | `auth/api/AuthController.java`, `PasswordService.java` line 80 |
| 2.1.7 | Check against top breached passwords | Breached-password list is checked, but the bundled list has only 58 entries | Partially | `auth/domain/BreachedPasswords.java`, `backend/src/main/resources/security/breached-passwords.txt` (58 lines); load a top-100k list or a k-anonymity API |
| 2.1.8-2.1.12 | Strength meter, paste allowed, show-password option | Frontend behaviour; not inspected here | Not yet verified | `frontend/apps/*` (check forms) |
| 2.1.9-2.1.10 | No composition rules, no periodic rotation | No composition rules, no expiry in code | Met | `PasswordPolicy.java` |
| 2.2.1 | Anti-automation against credential stuffing and lockout | Account lockout after 10 failures for 15 minutes; per-IP login limit 30/15 min; but the limiter is in process and keyed on the TCP peer (see gaps G2) | Partially | `auth/domain/User.java` `MAX_FAILED_LOGINS = 10`; `common/security/RateLimiter.java`; `auth/api/Requests.java` |
| 2.2.2 | SMS/e-mail only as secondary verification, not primary login | Retailers and phone-login staff authenticate by SMS code alone (ADR 0015, decisions D2, D46) | Gap | `auth/application/OtpService.java`; accepted design: needs a written risk acceptance |
| 2.2.3 | Notify users after credential or factor changes | Not found in code (password change/reset e-mail notification) | Not yet verified | search `PasswordService.java` |
| 2.3.x | Authenticator lifecycle: invitation/initial secrets random, expire | Invitation and reset tokens are random 32 bytes, stored as SHA-256 hashes, expire | Met | `auth/application/Secrets.java` `newToken`; `InvitationService.java`; `PasswordResetToken.java` (`tokenHash`) |
| 2.4.1-2.4.4 | Passwords stored with an approved salted one-way function | Argon2id (19 MiB, 2 iterations, 1 lane, 16-byte salt, 32-byte hash) | Met | `auth/infrastructure/Argon2PasswordHasher.java` |
| 2.4.5 | Additional keyed iteration (secret salt/pepper) for passwords | No pepper for passwords (the OTP pepper exists) | Gap | `Argon2PasswordHasher.java` |
| 2.5.1-2.5.7 | Recovery: no hints, no plaintext disclosure, tokens single use, enumeration-safe | Reset request is silent for unknown accounts; unknown users spend equal time (dummy hash); token stored hashed; password policy re-applied | Met | `PasswordService.java`, `LoginService.java`, `PasswordHasher.spendTime` |
| 2.7.1-2.7.6 | Out-of-band (SMS) codes: expire, single use, hashed, secure random, attempt limits | 6-digit SecureRandom codes, 5 minute life, HMAC-SHA256 with pepper, attempts counted and locked, resend cooldown, per-phone/IP limits; SMS offered by default (2.7.1 gap as 2.2.2) | Partially | `OtpService.java`, `Secrets.java`, `OtpChallenge.java` |
| 2.8.x | Time-based OTP (platform admins) | TOTP mandatory for platform admins; secret encrypted AES-256-GCM; staff optional MFA from the architecture is not implemented | Partially | `console/application/PlatformAuthService.java`, `console/infrastructure/Totp*.java`; no staff TOTP found |
| 2.10.1-2.10.4 | Service credentials not hard-coded, stored in a vault | Secrets come from env/Secrets Manager; but `application.yml` ships default DB passwords (`app-local`, `platform-console-local`) that apply if the variable is missing | Partially | `backend/src/main/resources/application.yml` datasource and console-datasource blocks (gap G10) |

### V3 Session management

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 3.1.1 | Session tokens never in URLs | Bearer header and host-only cookies only | Met | `common/security/BearerTokenFilter.java`, `auth/api/SessionCookies.java` |
| 3.2.1-3.2.4 | New session token on login; 64+ bits entropy; approved generation; stored securely | New refresh-token family on every sign-in; 256-bit SecureRandom tokens, SHA-256 hashed at rest; access token held in memory by the SPA | Met | `SessionService.java`, `Secrets.newToken`, `RefreshToken.java`; ADR 0013 |
| 3.3.1 | Logout invalidates the session | Logout revokes the refresh token family and clears cookies; logout-all revokes all | Met | `AuthController.logout`, `SessionService.revokeAll` |
| 3.3.2 | Re-authentication timeouts (L2: 12 hours, or 30 minutes of inactivity) | Staff idle 24 hours, absolute 14 days; retailers idle 30 days, absolute 90 days; access token 10 minutes. Exceeds L2 | Gap | `SessionService.java` lines 43-44 (`Lifetime`); decide and document an exception for field staff and retailers or shorten |
| 3.3.3 | Option to terminate other sessions after password change | Password change and reset revoke all sessions (`PASSWORD_CHANGED`) | Met | `PasswordService.java` lines 80, 138 |
| 3.3.4 | Users can view and terminate active sessions | No session list endpoint in the OpenAPI | Gap | `api-v1.yaml` (/auth/logout-all only) |
| 3.4.1-3.4.5 | Cookie flags Secure, HttpOnly, SameSite, `__Host-` prefix, path | `__Host-rt` (HttpOnly, Secure, SameSite=Strict, Path=/), `__Host-csrf` (readable, same flags); host-only | Met | `SessionCookies.java`; ADR 0013 |
| 3.5.x | Token-based session management: signed, key rotation, reuse detection | ES256 JWT, cell issuer and audience checks, `kid` rotation with several keys, refresh rotation with reuse detection revoking the family | Met | `TokenService.java`, `JwtKeys.java`, `SessionService.java` (`REUSE_DETECTED`) |
| 3.7.1 | Re-authentication or second factor for sensitive transactions | Not implemented (for example role change, adjustment approval, credit limits rely on the session and separation of duties) | Gap | no step-up flow in `AuthController` |

### V4 Access control

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 4.1.1-4.1.3 | Access control on trusted layer; least privilege; users cannot alter permissions | Permissions derived server-side from roles; checks in services; Owner-only role changes audited | Met | `Permissions.java`, `UserService.java`, `AuditWriter` usage (73 call sites) |
| 4.1.5 | Access controls fail securely (deny by default) | `anyRequest().authenticated()`, `/actuator/**` denyAll, unknown host surfaces rejected | Met | `SecurityConfig.java`, `TenantResolutionFilter.java` |
| 4.2.1 | Object-level access control (IDOR) | Tenant from host and token only, never from the body; PostgreSQL RLS on every tenant table (schema guard fails the migration otherwise); foreign ids return 404; warehouse/route/trip scopes | Met | `afterMigrate__schema_guards.sql`, `V1__foundation_extensions_rls_framework.sql`, `common/tenant/TenantAwareTransactionManager.java`, `database/tests/90_cross_tenant_isolation.sql`; the Hibernate filter layer is not implemented (gap G1) |
| 4.2.2 | CSRF defence on cookie-authenticated requests | Only refresh/logout use cookies, with double-submit token and constant-time compare; Origin must equal the host's origin on all state changes | Met | `SessionCookies.requireCsrf`, `OriginFilter.java`; ADR 0013 |
| 4.3.1 | Administrative interfaces use MFA | Platform console on its own host, password + TOTP, separate signing keys and audience | Met | `PlatformController.java`, `PlatformAuthService.java` |
| 4.3.2-4.3.3 | No directory listing or metadata leakage; step-up | `/actuator` denied, errors without stack traces or messages; no step-up | Partially | `SecurityConfig.java`; `application.yml` `server.error.*` |

### V5 Validation, sanitisation and encoding

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 5.1.1-5.1.5 | Input validation, HPP, strongly typed structured data, redirects | JSON only; Bean Validation, OpenAPI schema constraints, unknown fields rejected; no redirects | Met | controller `@Valid` records (for example `AuthController`), `application.yml` jackson block |
| 5.2.x | Sanitisation, template injection, SSRF, SMTP injection | Notification templates are plain string substitution from message bundles (no template engine); outbound URLs are server configuration, not user input; subject/body values are not stripped of CR/LF before SMTP | Partially | `reporting/application/NotificationService.java` `render`; `SmtpEmailSender.java`; add CR/LF stripping and test |
| 5.3.1-5.3.3 | Output encoding appropriate to context | API returns JSON with CSP `default-src 'none'`; web apps rely on React escaping; frontend not reviewed here | Partially | `SecurityConfig.java` CSP; `frontend/deploy/headers.json` |
| 5.3.4-5.3.5 | SQL injection: parameterised queries | JdbcClient named parameters and JPA; dynamic WHERE built from allow-listed clauses with parameters | Met | `common/crud/Where.java`, `ResourceEngine.java`; run a static check or SQL-injection tests to confirm no concatenation of user input |
| 5.3.6-5.3.9 | JSON, OS command, LFI/RFI injection | No process execution or default typing found by search; file keys cannot leave the storage directory | Met | search for `Runtime.exec`, `ProcessBuilder`, `activateDefaultTyping`: none; `common/storage/LocalFileStore.java` |
| 5.5.x | Safe deserialisation | JSON only, no Java serialisation, unknown properties rejected | Met | `application.yml` |

### V6 Stored cryptography

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 6.1.1-6.1.3 | Sensitive data encrypted at rest | RDS, backups, S3 and secrets under per-cell KMS keys (Terraform); TOTP secrets AES-GCM in the database | Met | `modules/cell-database/main.tf`, `cell/storage.tf`, `TotpSecretCipher.java` |
| 6.2.1-6.2.8 | Approved algorithms, constant-time comparison, no weak modes | ES256, HMAC-SHA256, SHA-256, AES-256-GCM, Argon2id; `MessageDigest.isEqual`/constant-time comparison; no MD5/SHA-1/ECB found | Met | `TokenService.java`, `Secrets.java`, `SessionCookies.requireCsrf` |
| 6.3.1-6.3.3 | Secure random generation | `SecureRandom` for tokens, OTP codes and request ids | Met | `Secrets.java`, `RequestIds.java` |
| 6.4.1-6.4.2 | Key management: secrets service, keys not exposed to the app unnecessarily | Secrets Manager + KMS; signing keys loaded into app memory from env; no HSM; rotation procedure documented but untested, TOTP key rotation impossible | Partially | `infra/terraform/cell/secrets.tf`, `runbooks.md` section 10 |

### V7 Error handling and logging

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 7.1.1-7.1.4 | No credentials/tokens/PII in logs; context in logs | Search found no log statement with phone, e-mail, password or token; JSON logs carry trace/request/tenant ids; production log content not yet inspected; the local SMS sink logs OTP texts (local only) | Partially | search of `LOG.` calls; `application.yml` logging |
| 7.2.1-7.2.2 | Log authentication, access-control and input-validation failures | Failed logins and lockouts audited; 401/403/validation responses are not all logged centrally | Partially | `LoginService.java` (`auth.login.failed`, `auth.account.locked`), `ProblemDetailsAdvice.java` |
| 7.3.x | Log integrity, injection protection, time sources | Audit log append-only in the database; stdout logs are not integrity-protected; UTC clock | Partially | `V6__audit_log_outbox_events.sql`; `database/README.md` rule 2 |
| 7.4.1-7.4.3 | Generic error messages, no stack traces, last-resort handler | RFC 9457 problems with stable codes; stack traces and messages disabled; global advice | Met | `common/error/ProblemDetailsAdvice.java`, `application.yml` `server.error` |

### V8 Data protection

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 8.1.1-8.1.6 | No caching of sensitive data; backups; privacy-relevant data | Spring Security default cache headers on API; explicit private 60 s caches on dashboard and portal catalogue; backups encrypted; no key from KMS in app; erasure and export exist for tenants (`TENANT_DATA` export, `purge_tenant`) | Partially | `ReportingController.java` line 97, `PortalCatalogueController.java` line 51, `V19__purge_tenant.sql`; verify headers at runtime |
| 8.2.x | Client-side data protection: no sensitive data in browser storage | Access token in memory; refresh in HttpOnly cookie; delivery PWA stores trip data offline in IndexedDB (not inspected here) | Partially | ADR 0013, ADR 0017; `frontend/` not reviewed |
| 8.3.1-8.3.8 | Sensitive data not in URLs, minimal collection, retention | No secrets in URLs; retention periods and deletion schedules for personal data not defined | Partially | PRD/architecture mention retention per jurisdiction; no implementation |

### V9 Communications

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 9.1.1-9.1.3 | TLS for all client traffic, strong protocols only | ALB `ELBSecurityPolicy-TLS13-1-2-2021-06`; HSTS 1 year includeSubDomains at the API and the nginx snippets | Met | `infra/terraform/cell/compute.tf`, `SecurityConfig.java`, `frontend/deploy/*.conf` |
| 9.2.1-9.2.5 | TLS for outbound and component connections, certificate validation | DB `sslmode=require` (no CA verification), gateway URLs https by configuration, SMTP TLS unspecified | Partially | `infra/terraform/cell/compute.tf` DB_URL; `application.yml` |

### V10 Malicious code

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 10.1.1 | Code analysis tools in the pipeline | Error Prone and NullAway at build; no SAST, no CodeQL, no pipeline | Gap | `backend/build.gradle.kts`; PQ-0.02 not started |
| 10.2.x | No backdoors, time bombs, unauthorised phone-home | No outbound calls except configured SMS/SMTP; dev seeder only with `app.dev-seed.enabled` and the local profile | Met | `devseed/*` `@ConditionalOnProperty`; code reading, not a formal review |
| 10.3.1-10.3.3 | Integrity of updates and dependencies; no subdomain takeover | No dependency locking or verification metadata; no SCA; subdomain DNS managed outside this repo | Gap | no `gradle.lockfile` or `verification-metadata.xml` |

### V11 Business logic

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 11.1.1-11.1.8 | Business logic sequential, limits per user, anti-automation, race conditions | State machines in services, idempotency keys (24 h), per-user and per-tenant rate limits, quantity and line limits, SoD, append-only ledgers, DB-level serialisation of stock and credit | Met | `common/idempotency/Idempotency.java`, `RateLimiter.java`, `api-v1.yaml` limits, `database/tests/*` |

### V12 Files and resources

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 12.1.1-12.1.3 | File upload size limits, zip bombs | CSV only, 10 MB multipart limit; no archive handling; no JSON body size limit found for the 1 MB rule in API design 5.1 | Partially | `application.yml` `spring.servlet.multipart`; gap G11 |
| 12.2.1 | Files from untrusted sources validated by type | CSV parsed by the app's own parser with formula neutralisation on export; no antivirus scanning | Partially | `imports/application/Csv.java`, `reporting/application/ExportRunner.java` line 226 |
| 12.3.1-12.3.6 | Path traversal, reflected download, SSRF, remote file inclusion | Storage keys cannot leave the directory; downloads by id and tenant; no remote includes; storage is local disk only today | Partially | `LocalFileStore.java`; `ExportController.java` (authorisation by tenant id and requester not reviewed in detail) |
| 12.4.1-12.5.2 | Files stored outside web root with limited permissions; no execution of uploads | Not served from a web root; buckets private, KMS, versioned (not used by code yet) | Partially | `infra/terraform/cell/storage.tf` |

### V13 API and web service

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 13.1.1-13.1.5 | Same encoding and validation on all API surfaces; schema validation; no sensitive data in errors | One OpenAPI contract, CI check planned to keep spec and code identical; problem details; request size limit missing | Partially | `api-v1.yaml`, `ProblemWriter.java` |
| 13.2.1-13.2.6 | RESTful methods, JSON schema validation, content type enforcement, CSRF, anti-replay | Methods per resource, Content-Type via Spring; idempotency for retry safety; Origin rule; `If-Match` concurrency | Met | `OriginFilter.java`, `Idempotency.java`, `ETags.java` |
| 13.3.x / 13.4.x | SOAP, GraphQL | Not used | n/a | REST only |

### V14 Configuration

| ASVS | Requirement (summary) | How this system meets it | Status | Evidence |
|---|---|---|---|---|
| 14.1.1-14.1.5 | Reproducible builds, config hardening, integrity of deployed artefacts | Dockerfile non-root layered image; read-only root filesystem and non-root user in the task definition; image pinned by digest; no signing or SBOM | Partially | `backend/Dockerfile`, `infra/terraform/cell/compute.tf` |
| 14.2.1-14.2.6 | Components up to date, no vulnerable libraries; SBOM; removal of unneeded features | No scanner, no SBOM, no update policy yet; versions are recent as of the catalogue | Gap | `backend/gradle/libs.versions.toml` |
| 14.3.1-14.3.3 | Debug off, no stack traces, no version disclosure | Debug endpoints denied, `/meta/version` is public by design (build and API version); stack traces off | Met | `SecurityConfig.java`, `VersionController.java` |
| 14.4.1-14.4.7 | HTTP security headers | API: CSP `default-src 'none'; frame-ancestors 'none'`, HSTS 1 year, `X-Content-Type-Options`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, COOP, CORP, asserted by an integration test; web apps: CSP, HSTS, Referrer-Policy, COOP/CORP, Permissions-Policy generated from one definition and checked for staleness; not yet verified on a live host or through the edge | Partially | `common/security/SecurityConfig.java`, `backend/src/test/.../common/SecurityHeadersIntegrationTest.java`, `frontend/deploy/headers.json`, `build-nginx.mjs --check` |
| 14.5.1-14.5.4 | HTTP request validation: allowed methods, Origin, CORS | CORS disabled (same origin through the edge), Origin rule on state changes, no Host spoofing (edge must overwrite Host: not yet configured) | Partially | `SecurityConfig.java` (`cors disabled`), `HostResolver.java`; edge not built |

## 4. Gaps found by inspecting the code

Severity here is a first judgement for triage (High: exploitable or defeats a control in production; Medium: weakens a control or blocks operations; Low: hardening). Each needs an owner and a ticket before G4; none has one yet.

| # | Finding | Evidence | Severity | Recommended fix |
|---|---|---|---|---|
| G1 | **The Hibernate tenant filter does not exist.** ADR 0003 and the architecture list "application filter plus PostgreSQL RLS" as two isolation layers. Search for `@Filter`, `FilterDef`, `@TenantId`, `SQLRestriction`, `enableFilter` finds nothing. Isolation relies on RLS (strong, enforced by schema guards and tests) plus per-query tenant handling | `common/persistence/BaseEntity.java`, `common/tenant/PersistenceConfig.java` | Medium (defence in depth lost; RLS still protects) | Implement the filter or amend ADR 0003, the architecture and the PRD so documents match the code |
| G2 | **Rate limiter is in memory and keyed on the TCP peer.** `RateLimiter` is a Caffeine cache of Bucket4j buckets per process (max 200,000 keys, 2 h idle expiry): with N API tasks the effective limit is up to N times higher, limits reset on every restart or deploy, and Redis is not used (stage 2). `Requests.client()` uses `request.getRemoteAddr()` and no forwarded-header handling is configured, so behind the ALB every client has the load balancer's address: the per-IP limits (login 30 per 15 min, OTP 20 per hour, password reset 10 per hour) apply to all users together (one attacker can lock out everyone's login, and limits never stop an attacker per source). Headers `RateLimit` and `RateLimit-Policy` promised in API design 5.9 are not emitted (only `Retry-After`) | `common/security/RateLimiter.java`, `auth/api/Requests.java`, `console/api/PlatformController.java` | High | Configure `server.forward-headers-strategy` with a trusted proxy chain (and make the edge set the client IP), move buckets to Redis or the edge/WAF, emit the draft RateLimit headers; add a test that two clients behind one proxy are limited separately |
| G3 | **Outbound calls: timeouts exist, the rest is open.** SMS gateways have a 5 s connect and read timeout (`app.sms.timeout`) and SMTP now has connect 5 s, read 10 s and write 10 s (`spring.mail.properties`, added with BE-9.01 while this review was in progress). Still missing: SMTP authentication and STARTTLS/TLS settings (only `MAIL_HOST` and `MAIL_PORT` are mapped, so a managed provider cannot be used as configured); no circuit breaker; the OTP request calls the gateway synchronously, up to about 10 s of latency when both gateways are slow; the outbox relay sends mail in sequence inside the per-tenant pass, so a slow server still delays all notifications of that tenant for up to 10 s per message | `common/messaging/FailoverSmsSender.java`, `SmtpEmailSender.java`, `application.yml` mail block | Medium | Map `spring.mail.username/password` and `mail.smtp.starttls.required`; consider sending OTP SMS from a bounded queue; add circuit breaking |
| G4 | **No dependency, image or secret scanning, no CI.** No `.github` or other pipeline, no Dependabot, OWASP dependency-check, SBOM, image scan, CodeQL or secret scan; no Gradle dependency locking or verification metadata; the workspace is not a git repository so branch protection and CODEOWNERS (PQ-0.01, 0.02) do not exist | `backend/build.gradle.kts`, `backend/gradle/libs.versions.toml`, `PROGRESS.md` | High (ASVS V10, V14.2; plan exit criterion) | Stand up the pipeline (PQ-0.02); enable dependency review, CodeQL, secret scanning, image scanning, SBOM; add `gradle/verification-metadata.xml` |
| G5 | **Metrics endpoint blocked and unmetered.** `/actuator/**` is denyAll except health and info; Prometheus cannot scrape; the HTTP latency histogram is not configured. Security events (login failures, lockouts, 403 rates) cannot be alerted on | `common/security/SecurityConfig.java`, `application.yml` | Medium (detection) | Management port inside the VPC; security event metrics; see the observability README |
| G6 | **Password policy below ASVS:** minimum 10 characters (ASVS 2.1.1 requires 12); bundled breached list has 58 entries; no password pepper (2.4.5) | `auth/application/PasswordPolicy.java`, `backend/src/main/resources/security/breached-passwords.txt` | Medium | Raise to 12, load a large breached-password corpus or use a k-anonymity API, update API design 3.8 and the UI messages |
| G7 | **Session lifetimes exceed Level 2.** Staff refresh tokens idle 24 h and absolute 14 days; retailers idle 30 days and absolute 90 days (ASVS 3.3.2 L2: 12 hours or 30 minutes inactivity). Field staff and retailers on low-end phones are the reason (ADR 0015, cost model SMS levers) | `auth/application/SessionService.java` lines 43-44 | Medium | Shorten staff idle/absolute lifetimes or record a signed risk acceptance for field roles and retailers with compensating controls (device binding, revocation UI) |
| G8 | **No way for users to list or end their own sessions** (3.3.4); no step-up authentication for sensitive transactions (3.7.1); **optional MFA for Owners** promised in the architecture STRIDE table is not implemented (TOTP exists only for platform admins) | `api-v1.yaml`, `AuthController.java` | Medium | Add session list and revoke endpoints and Owner TOTP |
| G9 | **SMS-code-only login** for retailers and phone-login staff conflicts with ASVS 2.2.2 and 2.7.1 (weak authenticator as primary). Accepted by ADR 0015 and decisions D2/D46 | `OtpService.java` | Medium (accepted design) | Record the risk acceptance with compensating controls (attempt limits, SMS caps, short codes life, device sessions) |
| G10 | **Default credentials in shipped config.** `application.yml` falls back to `DB_USER=app`, `DB_PASSWORD=app-local`, console user `platform_console` with `platform-console-local` when the environment variable is missing, outside the `local` profile too. A misconfigured production task would start with known passwords (the DB itself would reject them if the roles have different passwords, but this is a latent risk) | `backend/src/main/resources/application.yml` lines 9-10, 111-112 | Low to Medium | Remove defaults from the base profile; keep them only in the `local` profile; fail fast if absent |
| G11 | **JSON request size limit (1 MB, API design 5.1) is not enforced** in code; only multipart (10 MB) and form-post limits exist | `application.yml`, no filter found | Medium | Add a servlet/Tomcat limit and an edge (WAF) limit; test with a 2 MB body |
| G12 | **No S3 file store.** Imports, exports and error reports use `LocalFileStore` on the task's ephemeral disk: not encrypted, not shared between tasks, lost on restart; no antivirus step for uploads | `common/storage/LocalFileStore.java` | Medium (also an availability blocker) | S3 adapter with KMS encryption and private buckets (Terraform provides them), size and type checks, optional scan |
| G13 | **Tenant write freeze not implemented:** `writes_frozen_until` exists in `core.tenants` and the directory view but no code reads it, yet the restore runbook relies on it for incident containment. (A `SUSPENDED` tenant is refused entirely with 403 `TENANT_SUSPENDED` by `TenantResolutionFilter`, but no API endpoint sets that status) | `V2__tenants.sql`, `V20__tenant_directory_and_owner_invitation.sql`, search of `backend/src/main` | Medium | Enforce in a filter (503 for writes) with a test and add a platform endpoint to suspend/resume, or change the runbook |
| G14 | **TOTP key rotation impossible** (no re-encryption tool); signing-key rotation and secret rotation procedures are written but untested | `console/infrastructure/TotpSecretCipher.java`, `runbooks.md` section 10 | Low | Add a re-encryption job with key ids |
| G15 | **SMTP header injection not ruled out:** notification subjects are built by replacing `{name}` placeholders with payload values without stripping CR and LF | `reporting/application/NotificationService.java` `render` | Low (needs verification) | Strip control characters; add a unit test |
| G16 | **Logs:** JSON logs to stdout only; no central tamper-resistant store, no log-based security alerting; local SMS sink prints OTP texts (local only) | `application.yml`, `docker-compose.yml` | Low to Medium | Central logging with retention and access control (PQ-2.01) |
| G17 | **Edge unspecified:** the API trusts the `Host` header for tenant resolution; the ALB must only be reachable from the edge and the edge must overwrite `Host`. Terraform has the ingress variables but no edge exists | `infra/terraform/cell/network.tf`, `HostResolver.java` | High if the ALB is exposed | Build the edge (WAF, CDN), lock the ALB to its address ranges, test that a request with a forged Host to the ALB is refused |
| G18 | **Database TLS without certificate verification** (`sslmode=require`) | `infra/terraform/cell/compute.tf` | Low | Use `verify-full` with the RDS CA bundle in the image |

### 4.1 Fix status (BE-9.03, 2026-12-22)

Fixed in code and covered by tests (backend build: 126 tests, 0 failures). None of these has been re-reviewed by a person other than the author, and none has been through the external pen test.

| Gap | What changed | Still open |
|---|---|---|
| G2 | `server.forward-headers-strategy` is configurable (`FORWARD_HEADERS_STRATEGY`); the production Terraform sets it to `native`, so per-IP limits see the client address behind the ALB | Limits are still in memory per task (Redis in stage 2). `RateLimit` / `RateLimit-Policy` response headers are not emitted. The ALB must only be reachable from the edge (G17), or the forwarded header can be forged |
| G3 | SMTP authentication and STARTTLS are configurable (`MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_AUTH`, `MAIL_STARTTLS`) | Provider not chosen; no retry/back-off beyond the outbox's 5 attempts |
| G5 | HTTP latency histograms with 100 ms to 5 s buckets are enabled | Prometheus still cannot scrape: `/actuator/**` is denied on the public port. A management port inside the VPC (or an authenticated scrape path) is an infrastructure decision. Security-event metrics (login failures, lockouts) are not added |
| G10 | The default profile has no database user or password defaults; the app refuses to start without them. The `local` profile keeps the Docker Compose values. Terraform now also sets `DB_CONSOLE_USER` | Checked by a real `local`-profile start that the datasource URL resolves; the start then stopped because the local database was not running, so a full boot was not verified |
| G11 | `BodyLimitFilter` returns 413 `PAYLOAD_TOO_LARGE` for a declared JSON body over 1 MiB (multipart is exempt) | Chunked bodies have no declared length: the edge must cap them |
| G15 | Line breaks are replaced by a space in every value put into a notification subject or body | |

Not changed, needs a decision or infrastructure: G1 (no Hibernate tenant filter; RLS only: amend ADR 0003 or build the filter), G4 (CI and scanning), G6 (password length 12 and a larger breached-password list change the UI and tests), G7 (session lifetimes), G8 (session list/revoke, Owner MFA), G9 (accepted risk to record), G12 (S3 store), G13 (tenant write freeze), G14, G16, G17 (edge), G18.

## 5. Penetration test (external): not yet executed

Status: no vendor selected, no scope agreed, no contract, no dates. Nothing below has happened. The project plan recommends an external test; gate G4 requires no open high or critical findings.

### 5.1 Scope document (proposal for the vendor brief)

| Item | Proposal |
|---|---|
| Objective | Find vulnerabilities in the multi-tenant platform before launch, with emphasis on tenant isolation, authentication and session handling, and business-logic abuse (stock, credit, payments) |
| Environment | A dedicated **staging cell built from the same Terraform module** with production-like configuration and synthetic data. Never production |
| Targets | API `https://<slug>.app.<domain>/api/v1` and `https://<slug>.shop.<domain>/api/v1` (OpenAPI provided); platform console API on the console host; staff web app, retailer portal and delivery PWA; TLS and headers at the edge; direct reachability of the load balancer and object storage from the internet |
| Accounts supplied | Two tenants (A, B) each with an Owner, sales rep, warehouse staff, driver, accountant; two retailers per tenant with phone login (test numbers through an SMS sink the vendor can read); one platform admin with TOTP seed. Vendor also tests unauthenticated |
| Focus areas | Cross-tenant access (IDOR on every route, host/token mismatch, cached responses, exports, imports), authentication (login, OTP, reset, invitation), session (refresh rotation and reuse, CSRF, Origin, cookie scope across subdomains), authorisation by role and data scope, injection (SQL, CSV/formula, e-mail headers), file upload (CSV), rate limiting and enumeration, business logic (order approval separation of duties, stock reservation races, payment verification, idempotency replay, offline delivery sync tampering), API misuse (mass assignment, unknown fields), secrets and configuration, infrastructure exposure |
| Out of scope | Production; volumetric denial of service; social engineering or physical attacks on staff; the SMS and mail providers' systems; AWS itself; the global edge provider's internals (config of our rules is in scope) |
| Standards | OWASP ASVS 4.0.3 Level 2, OWASP WSTG, OWASP API Security Top 10 |
| Duration and effort | To be quoted (a first estimate is 8 to 12 person-days plus retest; not a quote) |
| Deliverables | Report with executive summary, method, per-finding detail (CVSS 3.1 vector, evidence, reproduction, fix advice), ASVS coverage statement; readout call; free retest of fixed findings within 60 days; raw notes and tooling output on request |

### 5.2 Rules of engagement (draft, to be agreed and signed)

| Rule | Text |
|---|---|
| Authorisation | Written authorisation signed by the Head of Engineering listing targets, source IPs and window; the vendor carries it during testing |
| Window | Dates and hours to be agreed; staging only; vendor tells the platform contact before starting and ending each day |
| Source addresses | Vendor declares fixed source IP ranges; traffic from others is treated as an attack |
| Intensity | No denial-of-service. Automated scanning at most 20 requests per second per host. Stop and call if latency or errors rise |
| Data | Synthetic data only; vendor must not exfiltrate real personal data, must report any real data seen; test output stored encrypted and deleted 30 days after the final report |
| Cross-tenant proof | Demonstrate with the supplied test tenants only; stop at proof of access, do not read beyond it |
| Messages | SMS and e-mail go to the sink or vendor-owned numbers and mailboxes; no messages to real people; SMS spend cap on the staging tenants |
| Destructive actions | No deletion of the staging database or buckets; vendor may create and modify data in test tenants; the platform team resets the environment afterwards |
| Credentials | Supplied through a password manager share, rotated after the test |
| Escalation | Critical findings (tenant data exposure, remote code execution, authentication bypass) are reported to the security owner within 4 hours by phone or secure message, not at the end |
| Emergency stop | The platform contact can stop the test at any time; named contacts and phone numbers recorded in the signed document |
| Confidentiality | NDA; findings shared only with named recipients; public disclosure only by agreement |
| Retest | Fixes are retested at no extra cost within 60 days |

| Field | Value |
|---|---|
| Vendor | not yet selected |
| Contract and NDA signed | not yet executed |
| Test window | not yet scheduled |
| Platform contact / security owner / emergency phone | |
| Report received | not yet executed |
| Retest completed | not yet executed |

### 5.3 Vendor selection checklist

| # | Criterion | Check | Result |
|---|---|---|---|
| 1 | Relevant accreditation (CREST, OSCP/OSWE/GWAPT holders) and named testers' CVs | requested | |
| 2 | Experience with multi-tenant SaaS and API-first testing; two references | requested | |
| 3 | Methodology covers ASVS L2, WSTG and API Top 10; sample report provided | requested | |
| 4 | Manual testing of business logic and authorisation, not only scanner output | confirmed in proposal | |
| 5 | Can test PWAs and offline sync, cookie-based session design across subdomains | confirmed in proposal | |
| 6 | Data handling: location, encryption, retention, subcontractors | requested | |
| 7 | Professional indemnity and cyber insurance | certificate requested | |
| 8 | Availability inside the launch window; retest included; severity scheme CVSS 3.1 | confirmed | |
| 9 | Conflict-of-interest declaration; no access beyond scope | signed | |
| 10 | Price, payment terms and how scope changes are handled | agreed | |
| 11 | Readout with developers; fix guidance quality | agreed | |
| 12 | Local presence or time zone fit for the first market (Bangladesh, UTC+6) | considered | |

### 5.4 Pre-test checklist (platform team)

| # | Item | Status |
|---|---|---|
| 1 | Staging cell rebuilt from Terraform, same configuration as production | not yet executed |
| 2 | Gaps G2, G4, G6, G8, G10, G11, G12 and G17 fixed or consciously accepted first (so the vendor does not spend the budget on known issues) | not yet executed |
| 3 | Test tenants, users, retailers, TOTP seed and SMS sink prepared | not yet executed |
| 4 | Monitoring and alerting on, runbooks ready, on-call told about the window | not yet executed |
| 5 | OpenAPI, architecture summary and role matrix handed to the vendor | not yet executed |
| 6 | Backup/restore point taken before the test | not yet executed |

## 6. Scans (must be clean for G4): not yet executed

| Scan | Tool (proposed) | Status |
|---|---|---|
| Dependency vulnerabilities (backend) | Dependabot or OWASP Dependency-Check or Gradle dependency review, in CI | not yet executed |
| Dependency vulnerabilities (frontend) | `pnpm audit` / dependency review in CI | not yet executed |
| Container image | Trivy or ECR scan on the release digest | not yet executed |
| Secret scanning | gitleaks or the platform's secret scanning | not yet executed |
| SAST | CodeQL (Java, TypeScript) | not yet executed |
| Terraform | tfsec/Checkov on `infra/terraform` | not yet executed |
| DAST baseline | OWASP ZAP baseline against staging | not yet executed |
| TLS and headers | testssl.sh / securityheaders on staging hostnames | not yet executed |

## 7. Sign-off

| Role | Name | Decision | Date |
|---|---|---|---|
| Security owner | | not yet reviewed | |
| Backend lead | | not yet reviewed | |
| Head of Engineering | | not yet reviewed | |
