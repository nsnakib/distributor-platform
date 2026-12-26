| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Head of Engineering |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# System Architecture and Global Scalability

> **Summary.** The platform is a multi-tenant SaaS built as **regional cells** behind a small **global control plane**. Each cell is a complete, independent copy of the stack serving a bounded set of distributors in one region. Growth means adding cells; entering a new country or meeting a residency rule means adding a region. The MVP launches as a **single cell in one region**, but every decision below is made now so that worldwide expansion needs no rewrite.

Related: [Tech Stack](tech-stack.md) · [Database Design](database-design.md) · [API Design](api-design.md) · [Engineering Standards](../engineering/engineering-standards.md) · [Cost Model](../operations/cost-model.md) · [Decisions](../reviews/2026-12-15-cto-review-resolution.md)

**Change log**
- 2.0 (2026-12-15): CTO review fixes — cookie isolation (D12), tenant context for jobs (D13), canonical stages (D14), residency gate and portable cells (D10), metric cardinality (D16), offline delivery (D9).
- 1.0 (2026-12-15): first version.

---

## 1. Goals and non-goals

**Goals**
- Serve distributors in any country, with their data stored in the region they choose or the law requires.
- Scale horizontally without a ceiling by adding cells, while keeping each cell small enough to operate and reason about.
- Limit the blast radius of any failure, bad deploy or noisy tenant to one cell.
- Keep the MVP simple: one cell, one region, one deployable backend, no throwaway work.
- Support every market's basics from day one: time zones, currencies, languages, number/address formats, low-end devices and patchy connectivity.

**Non-goals (for now)**
- Active-active multi-region writes for a single tenant (a tenant lives in exactly one cell).
- Cross-tenant features such as a shared retailer marketplace (excluded by the product model).
- Microservices: each cell runs a modular monolith; services are split only with evidence.

## 2. System context

```mermaid
flowchart LR
  staff[Distributor staff<br/>owner, sales, warehouse,<br/>delivery, accountant]
  retailer[Retailer users<br/>phone + OTP]
  platform[Platform team]
  sys((Distributor Operations<br/>Platform))
  email[Email provider]
  sms[SMS gateways<br/>local + fallback]
  pay[Payment provider<br/>later]
  wa[WhatsApp<br/>later]
  staff --> sys
  retailer --> sys
  platform --> sys
  sys --> email
  sys --> sms
  sys -.-> pay
  sys -.-> wa
```

External systems are reached only through adapters behind interfaces, so providers can differ per region (e.g. a local SMS gateway in Bangladesh).

## 3. Global architecture: control plane and cells

```mermaid
flowchart TB
  users[Users worldwide] --> edge
  subgraph edge[Global edge]
    e1[DNS + CDN + WAF<br/>TLS, DDoS protection<br/>static web apps]
    e2[Routing table:<br/>tenant subdomain -> home cell<br/>cached tenant directory]
  end
  cp[Global control plane<br/>tenant directory, onboarding,<br/>billing, platform ops] -- sync --> e2
  edge -- tenant A --> c1
  edge -- tenant B --> c2
  subgraph c1[Cell ap-south-1 / c1]
    a1[API instances] --- w1[Workers]
    a1 --- d1[(PostgreSQL<br/>primary + replica)]
    a1 --- r1[(Redis)]
    a1 --- s1[(Object storage)]
  end
  subgraph c2[Cell eu-central-1 / c1]
    a2[API instances] --- w2[Workers]
    a2 --- d2[(PostgreSQL<br/>primary + replica)]
    a2 --- r2[(Redis)]
    a2 --- s2[(Object storage)]
  end
```

### Global control plane
- **Tenant directory:** maps each tenant and subdomain to its home region and cell. Read-heavy, cached at the edge, replicated to every region.
- **Onboarding:** creates a tenant in the right cell based on country and residency choice. **Billing and plans** (after the MVP), platform admin console, global feature-flag defaults.
- Stores only minimal data: tenant id, name, subdomain, country, region, cell, plan, status, owner contact. No operational data.
- **Not in the request path** once routing is cached: if it is down, existing tenants keep working.
- In the MVP (stage 1) the control plane is a module inside the single cell behind a `TenantDirectory` interface; it is extracted at stage 3.

### Regional cell
- A complete, independent deployment: API instances, background workers, PostgreSQL (primary + replica), Redis and object storage, across multiple availability zones of one region.
- Serves a bounded set of tenants. Capacity target: about **500 distributors** or 70% of measured capacity, whichever comes first. A new cell is created from the same infrastructure-as-code module.
- Cells share nothing at runtime: no cross-cell queries, no shared caches.
- All of a tenant's data, including its retailers, lives in its home cell. Because each retailer account belongs to one distributor, no request needs data from two cells.
- **Portable by design (D10):** a cell uses only containers, PostgreSQL, S3-compatible object storage and Redis, so it can run on AWS, another cloud or a local provider where residency requires it.

### Request routing
- Each tenant has `{tenant}.app.example.com` (staff) and `{tenant}.shop.example.com` (retailers); custom domains later.
- The edge resolves the subdomain through the cached directory and forwards to the home cell's load balancer.
- Access tokens are issued by the home cell, name it in the issuer, and are rejected by every other cell.
- Login starts on the tenant's subdomain, so the cell is known before credentials are sent.

## 4. Session security across tenant subdomains (D12)

All tenants share one registrable domain, so browsers treat `a.app.example.com` and `b.app.example.com` as the **same site**; `SameSite` alone does not isolate tenants. Therefore:

| Control | Design |
|---|---|
| Refresh token | Cookie `__Host-rt`: host-only (no `Domain`), `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`. Never readable by JavaScript, never sent to another tenant's host. |
| Access token | Short-lived JWT in memory, sent as `Authorization: Bearer`. Never stored in cookies or local storage. |
| CSRF | Double-submit: readable cookie `__Host-csrf` echoed in `X-CSRF-Token` on refresh, logout and any cookie-authenticated state change; plus `Origin` must equal the tenant's own host. |
| Binding | Refresh tokens are bound to user, tenant and cell; a refresh whose tenant does not match the request host is rejected (`TENANT_MISMATCH`) and the token family revoked. |
| Rotation | Refresh tokens rotate on every use; reuse of an old token revokes the whole family. |

## 5. Tenant context outside requests (D13)

Row-level security needs `app.tenant_id` set on every transaction. Work that has no logged-in user is handled explicitly:

| Work | How tenant context is set | Database role |
|---|---|---|
| Tenant-owned jobs (reconciliation, cleanup, reports, imports) | `TenantJobRunner` iterates active tenants in the cell; one transaction per tenant with `SET LOCAL app.tenant_id`; audit actor `system:<job>` | `app` (RLS enforced) |
| Outbox relay | Reads unpublished events across tenants; each event carries tenant_id | `outbox_relay` — SELECT/UPDATE on `outbox_events` only |
| Partition and maintenance tasks | No tenant data read | `maintenance` — DDL on partitions only |
| Migrations | Schema only | `migrator` |

Cross-tenant roles are used only by dedicated worker code paths, owned by CODEOWNERS and covered by tests proving they cannot read business tables.

## 6. Scaling model

Canonical stages (D14):

| Stage | Shape | Typical size |
|---|---|---|
| 1 — MVP | One region, one cell; 2+ API instances; one Multi-AZ PostgreSQL | Up to ~100 distributors |
| 2 — Scaled cell | Autoscaling API, read replica, Redis, separate workers, ledger partitioning | Up to ~500 distributors per cell |
| 3 — Multiple cells | Several cells per region; tenant directory service; canary-cell deploys | Thousands of distributors |
| 4 — Multiple regions | Global control plane; regions per market and residency | Worldwide |
| 5 — Specialisation | Dedicated cells for the largest tenants; split modules only with evidence | Enterprise customers |

| Dimension | How it scales | Trigger |
|---|---|---|
| Requests | Add stateless API instances (autoscaling on CPU, latency) | p95 or CPU above target for 10 min |
| Database reads | Reports, dashboards, exports to the read replica | Primary CPU > 60% sustained |
| Database size | Monthly partitions for ledgers; archive closed periods | Ledger table > ~50 M rows |
| Database writes | Vertical first, then split the cell | Write load > 60% of tested capacity |
| Tenants | Add cells; place new tenants in the cell with most headroom | Cell at 70% capacity or 500 tenants |
| Countries | Add a region; register it in the control plane | Market entry or residency requirement |
| One very large tenant | Dedicated cell (same code, own database) | Tenant > 20% of a cell's capacity |
| Background work | Separate workers, queue per job type | Queue age above target |

**Tenant moves between cells** use a tested tool: copy the tenant's rows by `tenant_id`, catch up with logical replication, switch the directory entry during a short write freeze, then delete the source. This works because every row carries `tenant_id` and ids are globally unique (UUIDv7).

## 7. Availability and disaster recovery

| Item | MVP (one cell) | Global GA target |
|---|---|---|
| Availability SLO | 99.5% monthly | 99.9% monthly per cell |
| Zones | Multi-AZ database; ≥2 API instances in different zones | Same, ≥3 instances |
| Backups | PITR, 30 days, encrypted | Plus copies in a second region within the same jurisdiction |
| RPO / RTO — zone failure | ~0 / < 5 min (automatic failover) | same |
| RPO / RTO — region failure | 5 min / 4 h (restore in another region) | 5 min / 1 h (warm standby for large cells) |
| Control plane | Inside the cell with backups | Multi-region; directory replicas in every region |
| Deploys | Rolling with automatic rollback | Cell by cell: canary cell first, then waves |

## 8. Hosting region and data residency (D10)

- **Provisional launch region:** AWS ap-south-1 (Mumbai) — the nearest AWS region to the first market (there is no AWS region in Bangladesh).
- **Decision gate (end of Sprint 4):** the product owner obtains a legal opinion on Bangladesh data-protection requirements. If local storage is required, the launch cell runs on a Bangladesh provider; because cells are portable (section 3), this changes infrastructure modules, not application code.
- Backups stay within the same jurisdiction as the primary data.

## 9. Field conditions: offline and low-end devices (D9, D17)

- **Delivery PWA:** assigned trips and orders cached for offline viewing; delivery actions queued in IndexedDB with an idempotency key and device time `occurredAt`; automatic sync with retry; server applies actions in order, records `receivedAt`, and wins on conflict (the driver sees a notice).
- **Budgets:** portal and delivery pages LCP < 3 s on slow 4G / fast 3G; initial JS < 170 KB (portal) and < 150 KB (delivery). Staff desktop pages LCP < 2.5 s.

## 10. Globalisation

| Topic | Design |
|---|---|
| Time | Store UTC. Tenant and warehouse have an IANA time zone for business days, cut-offs and reports. |
| Currency | ISO 4217 on every amount; integers in the currency's minor unit using its exponent (JPY 0, BDT/USD 2, KWD 3). Tenant default currency; price lists carry their own. |
| Tax | Order lines store tax category, rate and amount from the MVP; statutory invoice formats per country after the MVP. |
| Language | All UI text in message files: English and Bangla at launch. Backend returns stable error codes; the UI translates. Emails and SMS templated per locale. |
| Writing direction | CSS logical properties only, so right-to-left languages work without redesign. |
| Formats | Intl formatting by locale; phones in E.164; structured addresses with country code. |
| Units | Products define their own units and conversion factors. |
| Legal | Residency per region; data processing agreements; tenant data export and deletion; retention per jurisdiction (e.g. GDPR). |

## 11. Security architecture

**Isolation layers**
- **Edge:** WAF, rate limiting, DDoS protection, TLS.
- **Cell:** cell-scoped tokens; separate networks, credentials and encryption keys per cell.
- **Tenant:** tenant from the host and token only; Hibernate tenant filter; PostgreSQL RLS; cross-tenant test suite on every build.
- **Role:** deny-by-default permissions in application services; separation of duties for approvals.
- **Data:** encryption at rest with per-cell keys; TLS in transit; secrets manager; no personal data in logs.

**Top threats (STRIDE)**

| Threat | Mitigation |
|---|---|
| Spoofing: stolen credentials, OTP abuse | Staff: Argon2id or phone OTP (D46); retailers: phone OTP; Argon2id, lockout, short access tokens, refresh rotation with reuse detection; OTP attempt limits, resend cooldown, per-phone/IP/tenant rate limits and SMS spend caps; optional MFA for owners |
| Tampering with stock, orders or balances | Append-only ledgers; UPDATE/DELETE revoked; audit log with actor and reason |
| Repudiation of approvals | Audit entries with user, time, request id, before/after; approver ≠ requester |
| Information disclosure across tenants | Isolation layers above; host-only cookies and CSRF (section 4); 404 on foreign ids |
| Denial of service by one tenant | Per-tenant rate and plan limits; cell capacity caps; dedicated cells |
| Elevation of privilege | Only Owners change roles; role changes audited and notified; checks in services, not only UI |

## 12. Data and integration architecture

- **System of record:** PostgreSQL per cell; strong consistency for orders, stock and receivables.
- **Events:** modules publish domain events through the transactional outbox. MVP: in-process dispatcher plus `outbox_relay` worker for external side effects (email, SMS). Stage 2: managed queue. Kafka only if volume or replay needs justify it.
- **Integrations (after MVP):** signed outgoing webhooks with retries and delivery log; incoming webhooks verified, deduplicated and processed asynchronously.
- **Analytics:** operational reports on the read replica; platform analytics in a separate warehouse fed by change-data-capture with personal data removed.
- **Search:** PostgreSQL trigram and full-text in the MVP.

## 13. Observability

- Metrics (RED per endpoint, JVM, pool, database, business metrics) with a `tenant` label for the **top 50 tenants by traffic per cell**; others as `other` (D16). Full per-tenant detail in logs and traces.
- OpenTelemetry traces across API, database and outbox; logs carry `trace_id`, `request_id`, `tenant_id`.
- Alerts on SLO burn rate; every alert has an owner and a runbook.

## 14. What the MVP builds now for global scale

| Built in the MVP | Why it matters later |
|---|---|
| `tenant_id` on every row, no cross-tenant queries | Tenants can move between cells and regions |
| UUIDv7 ids | No collisions when data moves |
| Tenant record: country, region, cell, time zone, currency, locale | Routing, residency and localisation need no schema change |
| Subdomain per tenant | Cell routing needs no URL change |
| `TenantDirectory` interface (single-cell implementation) | Replace with global control plane without touching modules |
| Cell-scoped token issuer; host-only cookies | Multi-cell auth works unchanged |
| One infrastructure-as-code cell module, portable building blocks | A new cell or region — or a local provider — is one module instance |
| UTC, currency exponents, tax fields, i18n, logical CSS | New countries are configuration |
| Provider adapters (email, SMS, storage) | Different providers per region |

## 15. Architecture decision records

| ADR | Decision |
|---|---|
| [0001](../adr/0001-backend-and-frontend-stack.md) | Java 25 + Spring Boot 4 backend; React + TypeScript frontends |
| [0002](../adr/0002-modular-monolith.md) | Modular monolith per cell |
| [0003](../adr/0003-shared-schema-multitenancy-rls.md) | Shared-schema multi-tenancy with Hibernate filter and RLS |
| [0004](../adr/0004-uuidv7-primary-keys.md) | UUIDv7 primary keys generated in the application |
| [0005](../adr/0005-cell-based-architecture.md) | Cell-based architecture with a global control plane |
| [0006](../adr/0006-subdomain-per-tenant.md) | Subdomain per tenant |
| [0007](../adr/0007-retailer-per-distributor.md) | One retailer account per distributor |
| [0008](../adr/0008-append-only-stock-ledger.md) | Append-only stock ledger with balances in the same transaction |
| [0009](../adr/0009-transactional-outbox.md) | Transactional outbox |
| [0010](../adr/0010-rest-openapi-contract.md) | REST with OpenAPI as the contract |
| [0011](../adr/0011-reference-cloud-and-portability.md) | AWS as reference cloud; portable cells |
| [0012](../adr/0012-money-time-localisation.md) | Money in minor units, UTC time, tenant time zones |
| [0013](../adr/0013-session-cookies-and-csrf.md) | Host-only cookies and CSRF across tenant subdomains |
| [0014](../adr/0014-tenant-context-for-jobs.md) | Tenant context for background jobs |
| [0015](../adr/0015-retailer-phone-otp.md) | Retailer login by phone + SMS OTP |
| [0016](../adr/0016-receivables-ledger.md) | Minimal receivables ledger and credit check |
| [0017](../adr/0017-offline-delivery-pwa.md) | Offline-capable delivery PWA |
| [0018](../adr/0018-docs-as-code.md) | Documentation published as PDF from Markdown sources |
