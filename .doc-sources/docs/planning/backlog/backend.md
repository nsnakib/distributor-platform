| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Engineering Lead (Backend) |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Backend Backlog

> Issue-ready backlog. Each item becomes one GitHub issue when the repository is created (title = ID + text; labels: `backend`, `sprint-N`). IDs read `BE-<sprint>.<n>` and line up with the [Project Plan](../project-plan.md). Decisions referenced as Dxx are in the [decision record](../../reviews/2026-12-15-cto-review-resolution.md).

## Sprint 0 — Foundations

- [ ] **BE-0.01** Spring Boot project in `backend/` (Java 25, Gradle Kotlin DSL, version catalog); module packages with api/application/domain/infrastructure.
- [ ] **BE-0.02** ArchUnit rules for layers and module boundaries; Spotless; Error Prone + NullAway.
- [ ] **BE-0.03** Common: Problem Details with stable codes, request id filter, MDC, JSON logs, Clock, Money (ISO 4217 exponents), Quantity, base entity (UUIDv7, @Version).
- [ ] **BE-0.04** Host-based tenant resolution behind `TenantDirectory` (single-cell implementation); `app.tenant_id` set per transaction.
- [ ] **BE-0.05** Actuator health/readiness; `GET /api/v1/meta/version`; Testcontainers base test; Dockerfile (layered, non-root).

## Sprint 1 — Identity, tenancy, sessions

- [ ] **BE-1.01** Staff login (Argon2id), lockout and rate limits; invitations; password reset.
- [ ] **BE-1.02** JWT access tokens (ES256, kid rotation) with user, tenant, cell, roles; refresh rotation with family reuse detection.
- [ ] **BE-1.03** Host-only `__Host-rt` cookie, CSRF double-submit, Origin check, refresh bound to tenant and cell (D12).
- [ ] **BE-1.04** OTP login for retailers and for staff with `PHONE_OTP` login method (D46). Retailer OTP: request/verify, hashing, limits, resend cooldown, per-tenant daily SMS cap; `SmsSender` with primary + fallback (D2).
- [ ] **BE-1.05** Permissions map and `@PreAuthorize` on every application service; user and role management.
- [ ] **BE-1.06** Platform admin: create tenant and first Owner.
- [ ] **BE-1.07** `TenantJobRunner` with audit actor `system:<job>` (D13).
- [ ] **BE-1.08** Generic tenant isolation test suite (API + cookie/CSRF cross-host).

## Sprint 2 — Master data and imports

- [ ] **BE-2.01** CRUD for categories, products, units, tax rates, warehouses, routes, route assignments, retailers, price lists, discount rules, tenant settings.
- [ ] **BE-2.02** Cursor pagination, filtering, sorting; ETag/If-Match; archive instead of delete.
- [ ] **BE-2.03** Sales reps see retailers on their assigned routes only.
- [ ] **BE-2.04** CSV import framework (job, validation, all-or-nothing, error report) for categories, products, retailers, routes, price lists.
- [ ] **BE-2.05** OpenAPI complete; spec export and openapi-diff gate.

## Sprint 3 — Pricing, orders, receivables core

- [ ] **BE-3.01** Pricing engine: price resolution, best single discount rule, BUY_X_GET_Y free lines, manual discount cap → ON_HOLD (D3).
- [ ] **BE-3.02** Tax computation per line with `prices_include_tax` (D34).
- [ ] **BE-3.03** Order aggregate and state machine (early states) with exhaustive transition tests; status history.
- [ ] **BE-3.04** Submit validation: stock availability (D21), credit check (D4, D22), duplicate detection (D23); hold and approve/reject with no self-approval (D35); free-goods lines reduced to available (D48); best-value rule selection (D49).
- [ ] **BE-3.05** Idempotency-Key handling; per-tenant order numbers; edit rules by state.
- [ ] **BE-3.06** Receivables core: entries, balances in same transaction, opening-balance import (before go-live only, D36).

## Sprint 4 — Inventory ledger

- [ ] **BE-4.01** StockService: movement + balance in one transaction; locks in fixed order (warehouse, product).
- [ ] **BE-4.02** RESERVE on accept, RELEASE on cancel; receipts; adjustment request/approval (requester ≠ approver).
- [ ] **BE-4.03** Stock counts (DRAFT → SUBMITTED → CLOSED) creating CYCLE_COUNT adjustment requests (D30).
- [ ] **BE-4.04** Opening stock import (OPENING_BALANCE movements, before go-live only).
- [ ] **BE-4.05** Nightly reconciliation job via TenantJobRunner with alert on mismatch.
- [ ] **BE-4.06** Concurrency test (50 parallel orders, last 10 units); jqwik ledger invariants; reservation metrics.

## Sprint 5 — Warehouse and dispatch

- [ ] **BE-5.01** Pick tasks on accept; assignment; record picked quantities; short-pick → RELEASE + discrepancy.
- [ ] **BE-5.02** Pack; cancellation in PICKING/PACKED by Warehouse manager (RELEASE, put-away recorded).
- [ ] **BE-5.03** Delivery trips by route; dispatch → DISPATCH movements; trip state PLANNED → DISPATCHED.

## Sprint 6 — Delivery (offline) and returns

- [ ] **BE-6.01** Delivery batch sync endpoint: ordered actions, idempotency, occurredAt/receivedAt, server-wins conflict results (D9).
- [ ] **BE-6.02** Deliver / partial / fail; INVOICE entry with free-goods recalculation (D25); reschedule from DELIVERY_FAILED.
- [ ] **BE-6.03** Trip return and check-in: DELIVERY_RETURN movements, count discrepancies, trip CLOSED (D24).
- [ ] **BE-6.04** Returns: request (portal, driver, rep), approve/reject, receive → CUSTOMER_RETURN + CREDIT_NOTE; DAMAGED write-off (D26–D29).
- [ ] **BE-6.05** Field cash/cheque collection by drivers and reps → payment PENDING_VERIFICATION (D32).

## Sprint 7 — Receivables, control, onboarding

- [ ] **BE-7.01** Payments: Accountant recording (VERIFIED), verification/rejection of pending payments, receivable adjustment requests with Owner approval and sole-Owner self-approval flag (D45, D54); export jobs (D55).
- [ ] **BE-7.02** Retailer statement endpoint (running balance, D33).
- [ ] **BE-7.03** Audit entries for every state change (test: exactly one per change); audit log query API.
- [ ] **BE-7.04** Discrepancies list/resolve; dashboard summary (cached 60 s).
- [ ] **BE-7.05** Outbox relay worker (`outbox_relay` role) with retries and dead letter; email and SMS templates (English, Bangla); optional dispatch SMS (D31).
- [ ] **BE-7.06** Onboarding: go-live flag, checklist status endpoint.

## Sprint 8 — Retailer portal

- [ ] **BE-8.01** `/api/v1/portal/*` with retailer-scoped security.
- [ ] **BE-8.02** Catalogue with resolved prices, availability hints, active schemes.
- [ ] **BE-8.03** Server-side cart; checkout via the order service (source PORTAL); tracking; balance (if visible) and statement; payment reference; return request.
- [ ] **BE-8.04** Tests: retailer users blocked from staff endpoints and other retailers' data.

## Sprint 9 — Hardening and launch

- [ ] **BE-9.01** Per-tenant/user rate limits and plan limits; timeouts and retries on outbound calls; graceful shutdown.
- [ ] **BE-9.02** Fix findings from k6 load/soak (p95 300/500 ms at 2× peak).
- [ ] **BE-9.03** Security review (ASVS L2) fixes; SLO dashboards and burn-rate alerts; runbooks.
- [ ] **BE-9.04** Remove rolled-out feature flags; publish internal API docs.

## Definition of done

- Module and layer rules pass (ArchUnit); formatting and static analysis clean.
- Endpoint in OpenAPI, validated, permission-checked, in the tenant isolation suite.
- Unit tests for rules; integration tests for success, validation, permission, not-found.
- State changes audited; logs/metrics carry tenant and request ids.
- Required approvals (D11); merged with green gates; deployed to staging.
