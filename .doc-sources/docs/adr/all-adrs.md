| | |
|---|---|
| **Status** | Accepted |
| **Owner** | Head of Engineering |
| **Version** | 1.0 |
| **Last updated** | 2026-12-15 |

# Architecture Decision Records

All accepted ADRs in one document. Accepted ADRs are never edited; a new ADR supersedes an old one.

## ADR 0001: Backend and frontend stack

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
We need a stack that is reliable for transactional business software, has a large hiring pool, and suits a team that already knows Java and React.

### Decision
Backend: Java 25 (LTS) with Spring Boot 4, Gradle, PostgreSQL 18. Frontends: React + TypeScript (strict) with Vite, TanStack Query, Tailwind and shadcn/ui.

### Consequences
Mature security, transactions and scheduling; large ecosystem. Two languages across the stack (Java and TypeScript), bridged by an OpenAPI-generated client.

### Alternatives considered
Quarkus (smaller ecosystem; its startup and memory advantages do not matter for one API per cell). NestJS (would add a second backend language for a Java team).

---

## ADR 0002: Modular monolith per cell

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
The product has clear domains (orders, inventory, warehouse, delivery, receivables) but a small team and an early product.

### Decision
One deployable backend per cell, organised as modules with api / application / domain / infrastructure layers. Modules talk only through public application interfaces or domain events. Boundaries enforced by ArchUnit.

### Consequences
Simple operations and strong transactions across modules. A module can be extracted later if its load profile differs.

### Alternatives considered
Microservices from day one (operational overhead and distributed transactions without evidence of need).

---

## ADR 0003: Shared-schema multi-tenancy with row-level security

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Hundreds of small and mid-sized distributors must be served cheaply with strict data isolation.

### Decision
One schema per cell; `tenant_id` on every tenant-owned row. Isolation in three layers: tenant from host and token only, Hibernate tenant filter, PostgreSQL row-level security on `app.tenant_id` set per transaction. Cross-tenant test suite on every build.

### Consequences
Lowest cost per tenant and simple migrations. Every query and index must be tenant-first. Very large tenants move to dedicated cells.

### Alternatives considered
Database per tenant (operational cost at hundreds of tenants). Schema per tenant (migration fan-out, catalogue bloat).

---

## ADR 0004: UUIDv7 primary keys generated in the application

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Ids must be globally unique (tenant moves between cells), safe to expose, and index-friendly.

### Decision
UUIDv7 primary keys generated in the application before insert. Human-friendly numbers (order_no, invoice_no) are separate per-tenant sequences.

### Consequences
Time-ordered ids keep B-tree inserts local. 16-byte keys are larger than bigint; acceptable at our scale.

### Alternatives considered
bigint sequences (collide across cells), UUIDv4 (random inserts hurt index locality).

---

## ADR 0005: Cell-based architecture with a global control plane

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
The product must scale to many countries, respect data residency and limit blast radius.

### Decision
Independent regional cells, each a full copy of the stack for a bounded set of tenants, behind a small global control plane (tenant directory, onboarding, billing). MVP is one cell with the directory behind an interface.

### Consequences
Horizontal growth by adding cells; residency by region; failures contained to one cell. Requires tenant-move tooling and per-cell operations automation.

### Alternatives considered
Single global deployment (blast radius, residency), per-tenant deployments (cost).

---

## ADR 0006: Subdomain per tenant

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Requests must be routed to the tenant's home cell before authentication, and users need a stable URL.

### Decision
Each tenant gets `{tenant}.app.example.com` (staff) and `{tenant}.shop.example.com` (retailers). Tenant is resolved from the host; custom domains later.

### Consequences
Routing works at the edge; requires wildcard DNS and certificates and careful cookie scoping (ADR 0013).

### Alternatives considered
Path-based tenants (/t/{tenant}) — harder to route at the edge and weaker browser isolation.

---

## ADR 0007: One retailer account per distributor

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
A retailer may buy from several distributors, but each distributor's data must stay private.

### Decision
A retailer account exists inside one distributor's tenant. A person buying from two distributors has two accounts (one per subdomain).

### Consequences
All of a tenant's data lives in one cell; no cross-tenant identity. Slight inconvenience for multi-distributor retailers.

### Alternatives considered
Global retailer identity linked to many tenants (cross-cell data, harder isolation).

---

## ADR 0008: Append-only stock ledger with balances in the same transaction

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Stock figures must be correct, explainable and never oversold under concurrency.

### Decision
Every stock change is an immutable row in `stock_movements`; `stock_balances` (on_hand, reserved) is updated in the same transaction with row locks taken in a fixed order (warehouse, product). Nightly reconciliation recomputes balances from movements.

### Consequences
Full traceability and fast reads. Corrections are new movements, never edits.

### Alternatives considered
Mutable stock totals only (no audit trail), event sourcing everything (complexity).

---

## ADR 0009: Transactional outbox for side effects

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Emails, SMS and events must be sent exactly when the business transaction commits.

### Decision
Side effects are written to `outbox_events` in the same transaction and delivered by the `outbox_relay` worker with retries and a dead-letter state.

### Consequences
No lost or phantom messages; consumers must be idempotent.

### Alternatives considered
Sending directly inside transactions (lost or duplicate messages on failure).

---

## ADR 0010: REST with OpenAPI as the contract

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Two web apps now and an Android app later consume the same API.

### Decision
REST + JSON under /api/v1. The OpenAPI spec is the contract, reviewed in pull requests; the TypeScript client is generated (orval); CI blocks breaking changes.

### Consequences
Typed clients and safe evolution; additive changes only within v1.

### Alternatives considered
GraphQL (more complex caching and authorisation for little gain here).

---

## ADR 0011: AWS as reference cloud with portable cells

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
We need managed infrastructure now but may have to host in countries without AWS regions.

### Decision
AWS is the reference provider (launch region ap-south-1, provisional). Inside a cell only portable building blocks are used: containers, PostgreSQL, S3-compatible storage, Redis. Edge and control-plane services may be AWS-specific.

### Consequences
A cell can be rebuilt on another provider by swapping infrastructure modules.

### Alternatives considered
Deep use of AWS-only services inside cells (lock-in conflicts with residency needs).

---

## ADR 0012: Money, time and localisation

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
The product will run in many countries and currencies.

### Decision
Money as integer minor units with ISO 4217 currency and the currency's exponent; timestamps in UTC; tenant and warehouse IANA time zones for business days; all UI text in message files (English, Bangla at launch); CSS logical properties.

### Consequences
New markets are mostly configuration.

### Alternatives considered
Floating-point money, local-time storage, hard-coded formats.

---

## ADR 0013: Host-only cookies and CSRF across tenant subdomains

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
All tenant subdomains share one registrable domain, so browsers treat them as the same site and SameSite cookies do not isolate tenants.

### Decision
Refresh token in host-only `__Host-rt` (HttpOnly, Secure, SameSite=Strict); access token in memory as Bearer; CSRF double-submit (`__Host-csrf` + `X-CSRF-Token`) plus Origin check; refresh tokens bound to user, tenant and cell; rotation with reuse detection.

### Consequences
A compromised or malicious tenant page cannot use or receive another tenant's session.

### Alternatives considered
Domain-wide cookies (cross-tenant exposure), tokens in localStorage (XSS exposure).

---

## ADR 0014: Tenant context for background jobs

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Row-level security needs a tenant on every transaction, but jobs have no logged-in user.

### Decision
`TenantJobRunner` runs tenant-owned jobs one tenant per transaction with `SET LOCAL app.tenant_id` and audit actor `system:<job>`. Only two cross-tenant roles: `outbox_relay` (outbox table only) and `maintenance` (partitions only).

### Consequences
RLS is never bypassed by ordinary code; cross-tenant access is small, named and reviewed.

### Alternatives considered
A superuser connection for jobs (silent cross-tenant risk).

---

## ADR 0015: Retailer login by phone and SMS one-time code

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Most retailers in the launch market do not use email and share low-end phones.

### Decision
Retailer users log in with an E.164 phone number and a 6-digit SMS code (5-minute expiry, 5 attempts, 60 s resend, per-phone/IP/tenant limits, daily SMS spend cap per tenant). SMS via a local gateway with an international fallback. Staff keep email + password.

### Consequences
Easy onboarding for retailers; SMS cost and abuse must be monitored.

### Alternatives considered
Email + password for retailers (poor fit for the market), WhatsApp login (later channel).

---

## ADR 0016: Minimal receivables ledger and credit check

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Credit-limit checks and the Accountant role need retailer balances, but full invoicing is out of the MVP.

### Decision
Append-only `receivable_entries` (OPENING_BALANCE, INVOICE at delivery, PAYMENT, CREDIT_NOTE, ADJUSTMENT) with `retailer_balances` updated in the same transaction. Retailer payment references are verified by the Accountant. Credit check: balance + open orders + new order <= credit limit, else ON_HOLD.

### Consequences
Credit control and balances work from day one; statutory tax invoices and payment gateways come later.

### Alternatives considered
No credit checks in the MVP (rejected: core distributor need).

---

## ADR 0017: Offline-capable delivery PWA

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Delivery staff often lose connectivity on routes.

### Decision
Delivery pages are a PWA; trips are cached; delivery actions are queued in IndexedDB with idempotency keys and device time, synced automatically; the server applies them in order and wins on conflict.

### Consequences
Deliveries can be recorded anywhere; requires careful conflict UX. A native Android app may replace it later.

### Alternatives considered
Online-only delivery pages (unreliable in the field), native app in the MVP (extra platform).

---

## ADR 0018: Documentation published as PDF from Markdown sources

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

### Context
Generated PDFs could not be reviewed in pull requests and task lists drifted from the plan.

### Decision
Documents are published and distributed as PDF (docs/ and the development-team-docs/ handoff folder). Each PDF is generated from a Markdown source in .doc-sources/, which is what gets reviewed in pull requests; diagrams are Mermaid. Backlogs move into GitHub Projects when the repository is created. Tool versions are pinned in build files, not docs.

### Consequences
Readers get consistent PDFs; sources still change with the code they describe.

### Alternatives considered
PDF or wiki documentation (drifts, not reviewed).

---

