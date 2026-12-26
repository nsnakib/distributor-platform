| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Head of Engineering |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Engineering Standards

> The rules every sprint follows. Design before code; everything reviewed; rules enforced by automation; production measured against explicit targets. A rule changes only through an ADR.

**Change log**
- 2.0 (2026-12-15): review rule by team size (D11); cookies/CSRF (D12); tenant context for jobs (D13); field performance budgets (D17); OTP and offline rules; metric cardinality (D16); versions removed from text.
- 1.0 (2026-12-15): first version.

---

## 1. Principles

1. **Design before code.** Non-trivial work starts with a written design that others review.
2. **Automate the rules.** If a tool can check it, CI checks it and blocks the merge.
3. **Correctness over cleverness.** Orders, stock and balances are financial records: constraints live in the database, not only in code.
4. **Tenant isolation is non-negotiable.** Every request, query, job, log line and metric is tenant-aware.
5. **Backward compatible by default.** API and schema changes never break running clients or instances.
6. **You build it, you run it.** Every feature ships with metrics, alerts and a runbook entry.
7. **Small, reversible changes.** Small PRs, frequent deploys, feature flags, fast rollback.
8. **Design for the field.** Low-end phones, slow networks and interrupted sessions are normal, not edge cases.

## 2. Process

| Practice | Standard |
|---|---|
| Design docs | Required for work > 3 days, any new table, any public API change, any security-relevant change. Sections: context, goals/non-goals, proposal, data model, API, alternatives, risks, rollout/rollback, observability. One approval from another engineer. |
| ADRs | `docs/adr/`, numbered; accepted ADRs are never edited, only superseded. |
| Branching | Trunk-based; branches live < 2 days; rebased before merge. |
| Pull requests | < ~400 changed lines; what / why / how tested; screenshots for UI; linked issue; security checklist ticked. |
| Code review (D11) | 1 approval for all changes. **2 approvals** (CODEOWNERS: engineering lead + one other) for auth, tenancy, RLS, migrations, stock and receivables code. Teams with fewer than 4 engineers: 1 approval + mandatory security checklist. Review within 1 working day. |
| Commits | Conventional Commits; squash-merge. |
| Feature flags | Unfinished or risky work behind a per-tenant flag; flag removed within 2 sprints of full rollout. |
| Releases | Main always deployable; staging on every merge; production at least weekly; semantic versions; generated changelog. |
| Incidents | Severity levels, incident lead, status updates; blameless postmortem within 5 working days for SEV1/SEV2 with tracked actions. |
| Docs | Published as PDF; Markdown sources in `.doc-sources/` are updated in the same PR as the change they describe and the PDFs regenerated (ADR 0018). |

## 3. Backend (Spring Boot)

### Architecture
- **Modular monolith** — modules: auth, tenant, catalogue, route, retailer, pricing, order, inventory, warehouse, delivery, receivable, audit, notification, importing, plus common.
- **Layers per module:** `api` (controllers, DTO records) → `application` (services, transactions, permissions) → `domain` (entities, value objects, rules) → `infrastructure` (repositories, adapters).
- Modules call each other only through public application interfaces or domain events; enforced by ArchUnit.
- State transitions are domain methods (`order.accept(actor)`), never setters called from services.

### Code
- Formatting by Spotless (google-java-format); Error Prone + NullAway; zero warnings.
- Constructor injection only; classes final by default; DTOs are records; entities never leave the application layer.
- No `null` returns from public methods; validate at the boundary with Bean Validation.
- One injected `Clock`; times are `Instant` in UTC; local time only for business-day logic using tenant/warehouse time zones.
- Money is a value object: minor units + ISO 4217 currency with the currency's exponent. Never `double`/`float`.
- Configuration via environment variables; no secrets in code or config files.

### Transactions and concurrency
- `@Transactional` only on application services; short transactions; no remote calls inside.
- Optimistic locking (`@Version`) on mutable aggregates; pessimistic locks only on `stock_balances` and `retailer_balances`, always in a fixed order (warehouse → product; retailer) to avoid deadlocks.
- External side effects (email, SMS, events) only through the transactional outbox.
- Retryable creates (orders, receipts, payments, returns, delivery actions) require an `Idempotency-Key`.

### Tenant context (D13)
- Request code gets the tenant from the host and token only — never from a request body or query.
- Jobs use `TenantJobRunner` (one tenant per transaction, `SET LOCAL app.tenant_id`, audit actor `system:<job>`).
- Only `outbox_relay` and `maintenance` code paths may use cross-tenant roles; they live in dedicated packages owned by CODEOWNERS.

### Errors and logging
- RFC 9457 Problem Details with a stable `code` (e.g. `STOCK_INSUFFICIENT`; full catalogue in the API Design, D52); no stack traces to clients.
- Structured JSON logs with `request_id`, `tenant_id`, `user_id`, `trace_id`; never passwords, tokens, OTP codes or personal data.
- ERROR = needs a human; WARN = unexpected but handled; INFO = business events; DEBUG off in production.

## 4. API

Full catalogue: [API Design](../architecture/api-design.md).

| Topic | Standard |
|---|---|
| Style | REST, JSON, camelCase; plural kebab-case resources; non-CRUD actions as verb sub-resources (`POST /orders/{id}/approve`). |
| Contract | OpenAPI reviewed as part of the PR; generated TypeScript client; CI blocks breaking changes. |
| Versioning | `/api/v1`; additive changes only within a version; `Deprecation`/`Sunset` headers before removal in a new version. |
| Identifiers | UUIDv7 strings; human numbers (`orderNo`) are separate fields. |
| Pagination | Cursor: `limit` (default 50, max 200), `cursor`; response `items`, `nextCursor`. |
| Filtering / sorting | Query parameters; only indexed fields sortable. |
| Concurrency | ETag + `If-Match`; 412 on mismatch. |
| Idempotency | `Idempotency-Key` on retryable POSTs; same key + body replays the original response for 24 h; different body → 422. |
| Money / time | `{"amountMinor": 125000, "currency": "BDT"}`; ISO-8601 UTC timestamps. |
| Status codes | 200, 201 (+ Location), 202 (async job), 204, 400, 401, 403, 404 (also for other tenants' records), 409 (state conflict), 412, 422, 429. |
| Rate limits | Per tenant and per user; `RateLimit` headers; `Retry-After` on 429. |

## 5. Database

Full design: [Database Design](../architecture/database-design.md).

- **Naming:** snake_case; plural tables; FKs `<entity>_id`; `ix_`, `uq_`, `ck_` prefixes.
- **Keys:** UUIDv7; composite keys only for link tables; ledger tables use `(id, created_at)` to allow partitioning.
- **Standard columns:** `id, tenant_id, created_at, updated_at`; mutable tables add `created_by, updated_by, version`.
- **Types:** `timestamptz`; money `bigint` minor units + `currency char(3)`; quantities `bigint` in base unit; status as `text` + CHECK.
- **Integrity:** every enforceable rule is a constraint (NOT NULL, FK, CHECK, tenant-scoped UNIQUE). Ledgers (`stock_movements`, `receivable_entries`, `order_status_history`, `audit_log`) are append-only: UPDATE/DELETE revoked from `app`.
- **Multi-tenancy:** `tenant_id NOT NULL` + FK; RLS on every tenant table; every application index starts with `tenant_id`.
- **Roles:** `migrator` (DDL), `app` (DML, RLS enforced), `outbox_relay`, `maintenance` (D13).
- **Migrations:** Flyway, forward-only, never edit applied files; expand-and-contract for zero downtime; `CREATE INDEX CONCURRENTLY` on large tables; backfills as batched jobs.
- **Performance:** no N+1 (checked in tests); EXPLAIN ANALYZE on the staging dataset for every new query on a large table; 5 s statement timeout; reports on the replica when present.
- **Safety:** PITR, 30-day encrypted backups; quarterly restore drill.

## 6. Frontend

| Topic | Standard |
|---|---|
| Structure | Feature folders (`features/orders`) with components, hooks, routes, tests; shared UI in `packages/ui`. |
| TypeScript | strict; no `any`; API types only from the generated client. |
| State | Server state in TanStack Query; filters/sort/pagination in the URL; local state for UI only; no global store without an ADR. |
| Forms | React Hook Form + Zod; Problem Details mapped to fields. |
| Design system | shadcn/ui + design tokens; every shared component has a Storybook story. |
| UX states | Loading (skeleton), empty, error (with retry), offline and permission-denied states on every data view; destructive actions confirm. |
| Accessibility | WCAG 2.2 AA; axe in CI and Storybook; touch targets ≥ 44 px on tablet/phone screens. |
| Performance (D17, D47) | Staff desktop LCP < 2.5 s. Portal, delivery and sales-rep order pages LCP < 3 s on slow 4G / fast 3G; initial JS < 170 KB (portal) and < 150 KB (delivery) gzipped; INP < 200 ms; CLS < 0.1; routes code-split. |
| Offline (D9, D47) | Delivery actions go through the offline queue with idempotency keys; sales-rep order drafts autosave to IndexedDB; UI always shows sync state and queued actions. |
| Security | Access token in memory only; refresh via host-only cookie; send `X-CSRF-Token`; strict CSP; no `dangerouslySetInnerHTML`; UI permissions are hints, the API decides. |
| i18n | All strings in message files (English, Bangla); Intl formatting; CSS logical properties only; no hard-coded currency, time zone or country. |
| Quality | ESLint (typescript, react-hooks, jsx-a11y), Prettier, type check, Vitest + Testing Library, Playwright, Sentry with source maps. |

## 7. Testing

| Level | What | Tools | Rule |
|---|---|---|---|
| Unit | Domain rules, state machines, pricing/discounts, ledgers | JUnit, Mockito, Vitest | Every business rule and transition tested |
| Integration | Repositories, services, controllers with real PostgreSQL | Spring Boot Test, Testcontainers | Every endpoint: success, validation, permission, not-found |
| Tenant isolation | Every endpoint with another tenant's ids; cookie/CSRF cross-host tests | Shared suite | Runs on every build; failure blocks release |
| Contract | OpenAPI breaking changes | openapi-diff | None within v1 |
| Concurrency | Parallel reservation, double submit, duplicate offline sync | JUnit + executors | Never oversell; one effect per idempotency key |
| Property-based | Ledger invariants (stock, receivables) | jqwik | Balances always equal sum of entries |
| End-to-end | Critical journeys, desktop and throttled mobile | Playwright | Order-to-cash and portal ordering before every production deploy |
| Performance | Load and soak at planned peak and 2× | k6 | Before launch and major releases |

Coverage floor: 80% lines on `domain` and `application` packages. Flaky tests fixed or quarantined within 2 days.

## 8. Security

- Target **OWASP ASVS Level 2**; OWASP Top 10 considered in every design doc.
- Staff: Argon2id passwords or phone + SMS code (per user, D46); lockout; optional MFA for Owners. Retailers: SMS OTP with attempt limits, resend cooldown, per-phone/IP/tenant rate limits and daily spend caps; OTP codes stored hashed.
- Access tokens 15 min; refresh tokens rotate with reuse detection; host-only `__Host-` cookies; CSRF double-submit + Origin check; refresh bound to tenant and cell (D12).
- Authorisation deny-by-default in the application layer, including tenant and ownership checks.
- Secrets in a secrets manager, rotated; secret scanning on; least-privilege cloud and database roles.
- TLS everywhere; HSTS; security headers; CORS limited to the tenant's own origins.
- Weekly dependency updates; CodeQL and Trivy; high/critical findings block release.
- Personal data minimised, encrypted at rest, excluded from logs; tenant export and deletion supported.
- Second-engineer security review for auth, tenancy, file upload, OTP and receivables changes.

## 9. Reliability and operations

| Area | Standard |
|---|---|
| SLOs | Availability 99.5% monthly (MVP); p95 300 ms reads / 500 ms writes; error rate < 0.5%. Exhausted error budget pauses feature work. |
| Metrics | RED per endpoint; JVM, pool, database; business metrics (orders/hour, reservation failures, OTP sends, offline sync backlog). `tenant` label for top 50 tenants per cell, others `other` (D16). |
| Tracing | OpenTelemetry across API, database, outbox; linked to logs by `trace_id`. |
| Alerting | On symptoms (SLO burn rate, error spikes, SMS spend anomalies); every alert has an owner and a runbook. |
| Deployments | Rolling with readiness checks; auto-rollback; migrations before code and backward compatible. |
| Environments | Staging mirrors production config with synthetic data for 100 tenants; no production data outside production. |
| Runbooks | Database failover, high latency, stuck outbox, SMS gateway outage (switch to fallback), failed deploy, tenant data issue, offline sync backlog. |
| Capacity and cost | Monthly review of growth and spend per tenant against the [Cost Model](../operations/cost-model.md). |

## 10. Quality gates

| Gate | Checks | Blocks |
|---|---|---|
| Pull request | Build, unit + integration tests, tenant isolation suite, formatting, static analysis, ArchUnit, type check, lint, OpenAPI diff, CodeQL, secret scan, required approvals | Merge |
| Staging deploy | Trivy, migrations, smoke tests, Playwright critical journeys, Lighthouse CI | Promotion to production |
| Production deploy | Health/readiness, 15-minute error-rate and latency watch | Automatic rollback |
| Major release | Load test at 2× peak, security review sign-off, runbooks updated | Go-live |
