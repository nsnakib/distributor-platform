| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Head of Engineering (with Product Owner) |
| **Version** | 2.2 |
| **Last updated** | 2026-12-15 |

# Project Plan

> **Goal:** launch an MVP that lets a distributor run order-to-cash — orders, stock, picking, delivery, receivables — with full accountability, and lets its retailers order from a phone, on an architecture that scales worldwide.
> **Timeline:** 10 two-week sprints (Sprint 0–9). **Target launch end of week 20; committed date end of week 24** (4-week buffer). Pilot weeks 21–28 with the design partner and 1–2 more distributors.

**Change log**
- 2.2 (2026-12-15): applied Addendum B decisions D39–D52 (staff phone login, sales-rep mobile drafts, approvals in single-approver tenants).
- 2.1 (2026-12-15): applied Addendum A decisions D21–D38 (tax rates, cycle counts, trip check-in, field collections, returns flow).
- 2.0 (2026-12-15): re-planned after the CTO review — team of 4, lean Sprint 0, dependency-ordered sprints, 20% buffer, design partner from Sprint 1, decision gates, new scope (OTP, schemes, receivables, routes, offline delivery, opening imports).
- 1.0 (2026-12-15): first version.

Related: [PRD](../product/prd.md) · [System Architecture](../architecture/system-architecture.md) · [Database Design](../architecture/database-design.md) · [API Design](../architecture/api-design.md) · [UX Screen Inventory](../design/ux-screen-inventory.md) · [Engineering Standards](../engineering/engineering-standards.md) · [Backlog](backlog/) · [Decisions](../reviews/2026-12-15-cto-review-resolution.md)

---

## 1. Team and ways of working

| Role | Allocation | Owns |
|---|---|---|
| Engineering lead (backend) | 100% | Architecture, auth/tenancy, orders, receivables; CODEOWNER |
| Backend engineer | 100% | Catalogue, pricing, inventory, warehouse, delivery APIs |
| Frontend engineer | 100% | distributor-web, design system, retailer portal |
| Full-stack / platform engineer | 100% | CI/CD, infrastructure, observability, delivery PWA, imports; CODEOWNER |
| Product designer | 50% | UX inventory, flows, screens one sprint ahead |
| QA engineer | 50% | Test strategy, Playwright journeys, exploratory testing, UAT with design partner |
| Product owner | Part-time | PRD, priorities, design partner, legal/residency, SMS provider |

**Cadence:** 2-week sprints — planning, daily stand-up, mid-sprint design review, demo **with the design partner**, retrospective. Design and design docs run one sprint ahead of build.

**Rules:** [Engineering Standards](../engineering/engineering-standards.md) (design docs, review rules D11, quality gates, definition of done).

## 2. Scope summary

Full requirements: [PRD](../product/prd.md).

**In the MVP:** tenancy and onboarding (CSV imports incl. opening stock and opening balances); staff login (email) and retailer login (phone + SMS OTP); catalogue with categories, barcodes, units; warehouses; routes and retailers; price lists, discounts and buy-X-get-Y schemes; orders with the full state machine; stock ledger and reservations; picking, packing, cancellation after picking; delivery trips by route with check-in; offline-capable delivery with partial and failed deliveries; field cash collection; returns with credit notes; cycle counts; tax rates; minimal receivables (delivery invoices, payments, verification, adjustments, credit checks); audit log, discrepancies, dashboard, notifications; retailer portal.

**After the MVP:** statutory tax invoices, payment gateways, slab/cross-product schemes, Android app, WhatsApp, batch/expiry, multiple cells and regions, subscription billing.

## 3. Timeline and milestones

| Sprint | Weeks | Theme | Milestone / gate |
|---|---|---|---|
| — | before wk 1 | Team in place; design partner signed (G1) | |
| 0 | 1–2 | Foundations (lean) | M0: docs approved, local + staging running |
| 1 | 3–4 | Identity, tenancy, sessions | M1: secure multi-tenant foundation; G2: SMS provider contracted |
| 2 | 5–6 | Master data and imports | |
| 3 | 7–8 | Pricing, orders, receivables core | |
| 4 | 9–10 | Inventory ledger | M2: order to stock; **G3: residency decision** |
| 5 | 11–12 | Warehouse and dispatch | |
| 6 | 13–14 | Delivery (offline) and returns | |
| 7 | 15–16 | Receivables, control and onboarding | M3: order-to-cash end to end |
| 8 | 17–18 | Retailer portal | |
| 9 | 19–20 | Hardening and launch | **G4: go / no-go**; M4: production launch (target) |
| Buffer | 21–24 | Absorb slippage; otherwise start pilot early | M4 committed date |
| Pilot | 21–28 | Design partner + 1–2 distributors live | M5: pilot sign-off |

### Decision gates

| Gate | When | Owner | If not met |
|---|---|---|---|
| G1 Design partner signed | Before Sprint 1 | Product owner | Demos to internal proxy users; higher risk flagged to leadership |
| G2 SMS provider contracted (local + fallback) | End of Sprint 1 | Product owner | Fallback provider only; cost model re-run |
| G3 Data residency decision | End of Sprint 4 | Product owner + legal | Infra plan switches to a local provider cell; launch date reassessed |
| G4 Go / no-go | End of Sprint 9 | Head of Engineering + Product owner | Use buffer weeks; launch on committed date |

## 4. Sprint plan

Task-level items with IDs are in the backlog: [database](backlog/database.md) · [backend](backlog/backend.md) · [frontend](backlog/frontend.md) · [platform & QA](backlog/platform-qa.md).

### Sprint 0 — Foundations (weeks 1–2)
**Goal:** a working skeleton locally and on staging, with core quality gates; nothing more.
- **Docs:** PRD, database design, API design and UX inventory reviewed and approved.
- **Database:** Docker Compose (PostgreSQL 18, Mailpit, SMS sink, MinIO); DB roles; Flyway; V1 `tenants`; RLS framework.
- **Backend:** Spring Boot project with module skeleton; common building blocks (Problem Details, request id, JSON logs, Clock, Money, base entity); host-based tenant resolution behind `TenantDirectory`; ArchUnit rules.
- **Frontend:** pnpm workspace; two app shells; design tokens; i18n setup (English, Bangla); API proxy and `*.localhost` subdomains.
- **Platform:** repo, branch protection, CODEOWNERS, PR template with security checklist; CI core gates (build, tests, format, lint, type check, CodeQL, secret scan); container images; simple staging deploy.
- **Deferred on purpose:** Terraform cell module (Sprint 3), full observability (Sprint 2), Storybook (Sprint 2), Lighthouse CI (Sprint 9).
- **Exit:** a PR cannot merge with failing gates; merging deploys to staging; both apps show the API version on a tenant subdomain.

### Sprint 1 — Identity, tenancy, sessions (weeks 3–4)
- Staff login (Argon2id, or phone + OTP per user, D46), invitations, password reset, roles and permissions, user management.
- Retailer phone + OTP backend with SMS adapter, limits and spend caps.
- Host-only refresh cookie, CSRF double-submit, Origin check, token binding to tenant and cell (D12).
- Platform admin creates a tenant and its first Owner; `TenantJobRunner` (D13).
- Cross-tenant isolation suite (API and cookie/CSRF) on every build.
- **Frontend:** login, invitation, reset; auth module (in-memory token, silent refresh, CSRF header); permission-aware navigation; users and roles screens.
- **Exit:** tenant A cannot reach tenant B data through any endpoint or cookie; OTP abuse limits proven by tests.

### Sprint 2 — Master data and imports (weeks 5–6)
- Categories, products (barcode, units, tax category), tax rates, warehouses, routes, route assignments, retailers, price lists, discount rules (CRUD), tenant settings (incl. `prices_include_tax`, discount cap, balance visibility).
- CSV import framework (background job, all-or-nothing, error report) for categories, products, retailers, routes, price lists.
- Generated TypeScript client (orval) with drift check; data table, form and import UI; Storybook; observability baseline (metrics, logs, traces, Sentry).
- **Exit:** the design partner's catalogue and retailer list import cleanly into staging.

### Sprint 3 — Pricing, orders, receivables core (weeks 7–8)
- Pricing engine: price resolution, discount rules, buy-X-get-Y free lines, manual discount cap.
- Order state machine (DRAFT → SUBMITTED → ON_HOLD / ACCEPTED / REJECTED; CANCELLED from early states); status history; idempotency; duplicate detection; per-tenant order numbers.
- Receivables ledger core (`receivable_entries`, `retailer_balances`), opening-balance import, credit check on submit.
- **Frontend:** order list, detail with timeline, create order (route → retailer, scheme and cap feedback, mobile-first with draft autosave, D47), review queue for ON_HOLD.
- **Platform:** Terraform cell module; staging rebuilt from it.
- **Exit:** a sales rep creates an order with a scheme; an order over the credit limit goes ON_HOLD and is approved.

### Sprint 4 — Inventory ledger (weeks 9–10)
- Stock movements and balances; RESERVE on accept, RELEASE on cancel; submit refused on shortage (D21); receipts; adjustments with separation of duties; cycle counts creating adjustment requests (D30); opening stock import; nightly reconciliation via `TenantJobRunner`.
- Concurrency and property-based tests; reservation metrics.
- **Frontend:** stock overview, product ledger, goods receipt, adjustment request and approval.
- **Exit (M2):** 50 parallel orders for the last 10 units never oversell; reconciliation reports zero mismatches. **G3 residency decision.**

### Sprint 5 — Warehouse and dispatch (weeks 11–12)
- Pick tasks, picking with barcode input, short-pick (RELEASE + discrepancy), packing, cancellation after picking (Warehouse manager).
- Delivery trips by route; dispatch writes DISPATCH movements.
- **Frontend:** warehouse work queue and tablet picking screen; dispatch board by trip.
- **Exit:** accepted orders flow to PACKED and DISPATCHED on a trip, with stock correct at each step.

### Sprint 6 — Delivery (offline) and returns (weeks 13–14)
- Delivery PWA: cached trips, offline action queue, batch sync endpoint with idempotency and ordering.
- DELIVERED / PARTIALLY_DELIVERED / DELIVERY_FAILED; reschedule; INVOICE receivable entries on delivery with free-goods recalculation (D25).
- Trip return and check-in by Warehouse manager: DELIVERY_RETURN movements and count discrepancies (D24).
- Field cash/cheque collection by drivers and sales reps, pending Accountant verification (D32).
- Customer returns: REQUESTED → APPROVED/REJECTED → RECEIVED; GOOD/DAMAGED condition with damaged write-off; CUSTOMER_RETURN movements and CREDIT_NOTE entries (D26–D29).
- Playwright journeys with throttled network and offline mode.
- **Exit:** a driver completes a trip offline with a partial and a failed delivery; after sync, stock and balances are correct.

### Sprint 7 — Receivables, control, onboarding (weeks 15–16)
- Payments recorded by Accountant; verification of retailer payment references and field collections; receivable adjustments with Owner approval; retailer statements.
- Audit log viewer, discrepancies with resolution, owner dashboard, notifications (email and SMS via outbox).
- Tenant onboarding wizard and go-live checklist.
- **Exit (M3):** order-to-cash runs end to end for the design partner's data on staging.

### Sprint 8 — Retailer portal (weeks 17–18)
- Phone + OTP login, catalogue with own prices, availability hints and active schemes, cart, checkout through the same order service ("reduce to available" on shortage), order tracking, optional dispatch SMS, balance and statement, payment reference, return request; PWA install; English and Bangla (both at launch, D37).
- **Exit:** a retailer orders on a low-end Android phone over throttled 3G within budget (D17).

### Sprint 9 — Hardening and launch (weeks 19–20)
- k6 load at planned peak and 2×, 4-hour soak; query review; fixes.
- Security review against ASVS Level 2 (external penetration test recommended); dependency and image scans clean.
- SLOs, dashboards, burn-rate alerts; runbooks; restore drill; production cell; Lighthouse CI; accessibility audit.
- **Exit (G4, M4):** targets met at 2× peak; no open high/critical findings; restore within RTO; go / no-go signed.

## 5. Definition of ready and done

**Ready:** user story with acceptance criteria in the PRD; UX available for UI work; API and schema changes sketched; dependencies known.

**Done:** design doc/ADR if required; reviewed migration; OpenAPI updated; permission checks and isolation tests; unit + integration tests; e2e for user-facing flows; audit entries for state changes; metrics/logs in place; loading/empty/error/offline states; accessibility checks; behind a flag if incomplete; merged with green gates; deployed to staging; demoed.

## 6. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Cross-tenant data leak | Critical | Three isolation layers, host-only cookies + CSRF, isolation suite on every build, security review |
| Scope exceeds capacity | High | Buffer weeks; cut-list below; scope changes only via product owner |
| Residency requires local hosting | High | Portable cells; G3 decision by Sprint 4; cost model re-run |
| Stock or balance drift | High | Append-only ledgers, same-transaction balances, nightly reconciliation alerts |
| SMS cost or delivery problems | Medium | Two providers, caps and alerts, long retailer sessions |
| Offline sync conflicts confuse drivers | Medium | Server-wins with clear notices; field testing with the design partner in Sprint 6 |
| Low portal adoption | Medium | Sales reps still order on behalf of retailers; no install needed |
| Design partner disengages | Medium | Second candidate identified in Sprint 0; demo value every sprint |
| Key-person dependency | Medium | Two CODEOWNERS for critical code, design docs, ADRs, runbooks |

**Cut-list if behind** (in order): Storybook coverage beyond shared components; owner dashboard charts (keep KPI tiles); notification preferences; portal statement view (keep balance); receivable adjustments UI (Accountant via support).

## 7. Fallback: two-engineer team

If only two engineers are available: the retailer portal (Sprint 8) moves after launch; production infrastructure is built in Sprint 8 instead of Sprint 3; code review falls back to 1 approval + security checklist (D11); expect roughly 1.8× the timeline (launch around week 36).
