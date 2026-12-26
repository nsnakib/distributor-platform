| | |
|---|---|
| **Status** | Approved — authoritative |
| **Owner** | Head of Engineering |
| **Version** | 1.0 |
| **Last updated** | 2026-12-15 |

# CTO Review Resolution and Canonical Decisions

This record closes every finding from the CTO review of 2026-12-15. **Where any other document disagrees with this one, this one wins** until that document is updated. Each decision is also recorded as an ADR in [`docs/adr/`](../adr/).

---

## 1. Resolution of findings

| # | Finding | Resolution | Decision |
|---|---|---|---|
| F1 | Credit-limit check had no balance data | Minimal receivables ledger is **in the MVP** | D4 |
| F2 | 2 approvals impossible with 2 engineers | Team set to 4 engineers; rule kept for sensitive code, with a fallback for small teams | D1, D11 |
| F3 | `SameSite` cookies do not isolate tenant subdomains | Host-only `__Host-` cookies, CSRF double-submit token, Origin check, token bound to tenant | D12 |
| F4 | Background jobs had no tenant context under RLS | Tenant-scoped job runner plus narrowly-scoped system roles | D13 |
| F5 | Scaling stages inconsistent across docs | One canonical stage table (section 5) | D14 |
| F6 | Plan too large for team and timeline, no buffer | Re-planned: 4 engineers, 10 sprints + 4-week buffer, lean Sprint 0 | D1 |
| F7 | No customer involvement until week 19 | Design-partner distributor from Sprint 1, demo every sprint | D19 |
| F8 | No designer | Part-time product designer from Sprint 0 | D1 |
| F9 | Retailers use phones, not email | Retailer login by phone + SMS one-time code in the MVP | D2 |
| F10 | Poor connectivity for delivery staff | Offline-capable delivery PWA with an action queue | D9 |
| F11 | Trade schemes and discounts missing | Price-list discounts, buy-X-get-Y (same product), capped manual discount in MVP | D3 |
| F12 | Routes (beats) missing | Routes, route assignment and delivery trips in MVP | D5 |
| F13 | No opening stock / opening balance import | CSV import for both | D6 |
| F14 | Products lacked barcode and categories | Barcode, categories table | D7 |
| F15 | Order states incomplete | Canonical state machine (section 3) | D8 |
| F16 | Data residency for Bangladesh unknown | Provisional launch region with a legal decision gate; portable cell | D10 |
| F17 | No cost model | Cost model document | D15 |
| F18 | Tenant metric cardinality | Top-N tenant labels, rest as `other` | D16 |
| F19 | Performance targets assumed 4G | Budgets for slow 3G on field-facing pages | D17 |
| F20 | Documentation process (PDF, duplication, todos) | Markdown in repo, merged tech stack, backlog as issue-ready files | D18 |
| F21 | Missing PRD, database design, API design, UX inventory, repo docs | Written | D18 |
| F22 | "JUnit 5" version pinned in docs | Write "JUnit"; pin version in the build | D18 |

---

## 2. Decisions

**D1 — Team and timeline.** 4 engineers: engineering lead (backend), backend engineer, frontend engineer, full-stack/platform engineer. Part-time: product designer (50%), QA engineer (50%), product owner. 10 two-week sprints (Sprint 0–9) = 20 weeks, plus **4 weeks of buffer** (20%). Target production launch end of week 20; committed date end of week 24. Pilot weeks 21–28. *Fallback for a 2-engineer team:* retailer portal moves after launch, production infrastructure built in Sprint 8, timeline roughly 1.8x.

**D2 — Authentication.** Staff: email + password (Argon2id). Retailer users: **phone number (E.164) + SMS one-time code**; no password. SMS sent through an adapter: a local Bangladesh SMS gateway primary, an international provider as fallback. OTP: 6 digits, 5-minute expiry, max 5 attempts, resend after 60 s, rate limits per phone, per IP and per tenant, daily SMS spend cap per tenant.

**D3 — Pricing, discounts and schemes.** Price lists (per retailer, else tenant default). `discount_rules` attached to a price list or to all retailers, targeting a product or a category, with validity dates and priority. MVP rule types: `PERCENT`, `FLAT_PER_UNIT`, `BUY_X_GET_Y` (same product, free units). One best rule applies per line (no stacking in the MVP). Free goods are separate order lines with `is_free = true`, price 0, and they reserve stock. Manual line discount by sales reps up to a tenant setting (default 5%); above it the order goes `ON_HOLD`. Slab, cross-product and stacked schemes are after the MVP.

**D4 — Receivables (minimal, in MVP).** Append-only `receivable_entries` per retailer: `OPENING_BALANCE`, `INVOICE` (posted at delivery for the delivered value, numbered "delivery invoice"), `PAYMENT`, `CREDIT_NOTE` (returns marked `RECEIVED`, see D27), `ADJUSTMENT` (Accountant, with reason, approved by Owner). `retailer_balances` summary updated in the same transaction. Payments: recorded by Accountant, or submitted as a reference by a retailer (`PENDING_VERIFICATION` → `VERIFIED` / `REJECTED` by Accountant). **Credit check on submit:** current balance + value of open (accepted, not yet delivered) orders + this order ≤ credit limit, else `ON_HOLD`. Statutory tax invoices (e.g. VAT forms) and payment gateways are after the MVP.

**D5 — Routes and trips.** `routes` (code, name, warehouse, visit weekdays). Each retailer belongs to one route. Sales reps are assigned to routes (`route_assignments`) and see the retailers on their routes. Deliveries are grouped into `delivery_trips` (route, driver, vehicle note, date), and the dispatch board works by trip.

**D6 — Onboarding imports.** CSV imports (validated, all-or-nothing, background job, error report) for: categories, products, retailers, routes, price lists, **opening stock** (per warehouse, posted as `OPENING_BALANCE` movements) and **opening retailer balances** (posted as `OPENING_BALANCE` receivable entries). Opening imports allowed only before the tenant's go-live date (see D36).

**D7 — Catalogue.** `categories` table (two levels). Products have `barcode` (optional, unique per tenant when present), `category_id`, `base_unit`, and units with conversion factors (e.g. case = 24 pieces). Quantities stored as integers in the base unit (use grams/millilitres as base for loose goods).

**D8 — Order state machine.** See section 3.

**D9 — Offline delivery.** Delivery pages are a PWA. Delivery actions (confirm, short, return, fail) are queued in IndexedDB, each with an idempotency key and the device time `occurred_at`; they sync automatically when online. Server records `received_at`, applies actions in order, and server state wins on conflict (the driver sees a notice). Assigned trips and their orders are cached for offline viewing. Full offline for other roles is out of scope.

**D10 — Hosting region and data residency.** Provisional launch region: **AWS ap-south-1 (Mumbai)**. Product owner obtains a legal opinion on Bangladesh data-protection requirements **by the end of Sprint 4** (decision gate). If local storage is required, the launch cell runs on a Bangladesh provider; the cell must therefore use only portable building blocks (containers, PostgreSQL, S3-compatible storage, Redis) — no AWS-only services inside a cell.

**D11 — Code review.** 1 approval for all changes; **2 approvals** (from CODEOWNERS: engineering lead + one other) for auth, tenancy, RLS, migrations, stock and receivables code. If the team has fewer than 4 engineers: 1 approval plus the mandatory security checklist in the PR template.

**D12 — Session security across tenant subdomains.** Refresh token in a host-only cookie `__Host-rt` (no `Domain` attribute, `Path=/`, `HttpOnly`, `Secure`, `SameSite=Strict`). CSRF: double-submit token — readable cookie `__Host-csrf` echoed in header `X-CSRF-Token` on refresh, logout and every state-changing request that relies on cookies — plus an `Origin` header check against the tenant's own host. Refresh tokens are bound to user, tenant and cell; the server rejects a refresh whose tenant does not match the request host. Access tokens are sent as `Authorization: Bearer` and held in memory only.

**D13 — Tenant context outside requests.** A `TenantJobRunner` runs tenant-owned jobs (reconciliation, cleanup, reports) **one tenant at a time**, each in its own transaction with `SET LOCAL app.tenant_id`, recording actor `system:<job-name>` in the audit log. Only two cross-tenant database roles exist: `outbox_relay` (SELECT/UPDATE on `outbox_events` only, bypassing RLS on that table) and `maintenance` (partition management, no data access). Both are used only by dedicated worker code paths, reviewed by CODEOWNERS.

**D14 — Scaling stages.** See section 5.

**D15 — Cost model.** Documented in [`docs/operations/cost-model.md`](../operations/cost-model.md); reviewed monthly.

**D16 — Metric cardinality.** Metrics carry a `tenant` label only for the top 50 tenants by traffic in each cell (others as `other`); full per-tenant detail lives in logs and traces.

**D17 — Performance budgets.** Staff desktop pages: LCP < 2.5 s on broadband. Retailer portal and delivery pages: LCP < 3 s on slow 4G / fast 3G emulation, initial JS < 170 KB gzipped (portal) and < 150 KB (delivery routes). API: p95 < 300 ms reads, < 500 ms writes at planned peak.

**D18 — Documentation.** Documents are **published as PDF** (in `docs/` and the `development-team-docs/` handoff folder). Each is authored from a Markdown source kept in `.doc-sources/`, reviewed in pull requests and regenerated to PDF; each has a header table (Status, Owner, Version, Last updated). Tech stack is one document. Task checklists live in `docs/planning/backlog/` as issue-ready files and move into GitHub Projects when the repository is created. Tool versions are pinned in build files, not in docs (write "JUnit", not "JUnit 5").

**D19 — Design partner.** Sign one design-partner distributor before Sprint 1; sprint demos with them every two weeks; their data is used (with consent) to build realistic test data.

**D20 — Success metrics.** Defined in the PRD: onboarding time, order capture time, stock accuracy, discrepancy rate, portal adoption, weekly active users.

---

## 3. Canonical order state machine

States: `DRAFT`, `SUBMITTED`, `ON_HOLD`, `ACCEPTED`, `REJECTED`, `PICKING`, `PACKED`, `DISPATCHED`, `DELIVERED`, `PARTIALLY_DELIVERED`, `DELIVERY_FAILED`, `CANCELLED`.

| From | To | Trigger / who | Stock effect |
|---|---|---|---|
| DRAFT | SUBMITTED | Sales rep or retailer submits | — |
| SUBMITTED | ACCEPTED | Automatic when all validations pass | RESERVE |
| SUBMITTED | ON_HOLD | Automatic when a soft rule fails (credit, discount cap, possible duplicate); `hold_reasons` set (D57) | — |
| ON_HOLD | ACCEPTED | Owner, or sales rep with `orders.approve` | RESERVE |
| ON_HOLD / SUBMITTED | REJECTED | Owner or approver, reason required | — |
| ACCEPTED | PICKING | Pick task started | — |
| PICKING | PACKED | Picking and packing confirmed; short picks recorded | RELEASE for short-picked quantity |
| PACKED | DISPATCHED | Trip dispatched by Warehouse manager | DISPATCH (on_hand and reserved reduced) |
| DISPATCHED | DELIVERED | Driver confirms all lines delivered | receivable INVOICE posted |
| DISPATCHED | PARTIALLY_DELIVERED | Driver confirms with shortages/refusals | DELIVERY_RETURN for undelivered qty; INVOICE for delivered value |
| DISPATCHED | DELIVERY_FAILED | Driver records failure with reason | DELIVERY_RETURN for all qty on return to warehouse |
| DELIVERY_FAILED | PACKED | Warehouse manager reschedules | RESERVE again for returned qty |
| DELIVERY_FAILED | CANCELLED | Warehouse manager or Owner | — (already returned) |
| DRAFT, SUBMITTED, ON_HOLD | CANCELLED | Creator, approver or Owner | — / — / — |
| ACCEPTED | CANCELLED | Owner or Warehouse manager | RELEASE |
| PICKING, PACKED | CANCELLED | Warehouse manager only, reason required | RELEASE (goods put back; put-away recorded) |

Edits allowed in `DRAFT`, `SUBMITTED` and `ON_HOLD` only (re-validated on save). Returns after delivery are separate `returns` records; the order keeps its final delivery state. Every transition writes `order_status_history` and an audit entry.

**Stock movement types:** `OPENING_BALANCE`, `RECEIPT`, `RESERVE`, `RELEASE`, `DISPATCH`, `DELIVERY_RETURN`, `CUSTOMER_RETURN`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`. `RESERVE`/`RELEASE` change `reserved` only; the others change `on_hand` (`DISPATCH` reduces both).

---

## 4. Canonical roles and data model

**Roles:** Platform admin (control plane only), Owner/Admin, Sales representative, Warehouse staff, Warehouse manager, Delivery staff, Accountant, Retailer user.

**Canonical tables** (every table except `tenants` and platform tables has `tenant_id`; UUIDv7 ids; standard columns per Engineering Standards):

- Tenancy and identity: `tenants`, `platform_admins`, `users`, `user_roles`, `refresh_tokens`, `invitations`, `password_reset_tokens`, `otp_challenges`, `tenant_settings`
- Catalogue: `categories`, `products`, `product_units`, `warehouses`
- Customers and routes: `routes`, `route_assignments`, `retailers`, `retailer_users`
- Pricing: `price_lists`, `price_list_items`, `discount_rules`
- Orders: `orders`, `order_lines`, `order_status_history`, `order_counters`, `idempotency_keys`, `carts`, `cart_items`
- Inventory: `stock_movements`, `stock_balances`, `stock_adjustment_requests`
- Warehouse and delivery: `pick_tasks`, `pick_task_lines`, `delivery_trips`, `deliveries`, `delivery_lines`, `returns`, `return_lines`
- Receivables: `receivable_entries`, `retailer_balances`, `payments`
- Cross-cutting: `audit_log`, `discrepancies`, `notifications`, `outbox_events`, `import_jobs`, `feature_flags`, `shedlock`

---

## 5. Canonical scaling stages

| Stage | Shape | Typical size |
|---|---|---|
| 1 — MVP | One region, one cell; 2+ API instances; one PostgreSQL (Multi-AZ) | Up to ~100 distributors |
| 2 — Scaled cell | Autoscaling API, read replica, Redis, separate workers, ledger partitioning | Up to ~500 distributors per cell |
| 3 — Multiple cells | Several cells in a region; tenant directory service; canary-cell deploys | Thousands of distributors |
| 4 — Multiple regions | Global control plane; regions per market and residency | Worldwide |
| 5 — Specialisation | Dedicated cells for the largest tenants; split modules only with evidence | Enterprise customers |

---

## 6. Documentation map

| Path | Document |
|---|---|
| `docs/README.md` | Index |
| `docs/product/prd.md` | Product requirements, glossary, success metrics |
| `docs/architecture/system-architecture.md` | Architecture and global scalability |
| `docs/architecture/tech-stack.md` | Tech stack (merged summary and reference) |
| `docs/architecture/database-design.md` | Database design |
| `docs/architecture/api-design.md` | API design |
| `docs/design/ux-screen-inventory.md` | Screens, navigation and user flows |
| `docs/engineering/engineering-standards.md` | Engineering standards |
| `docs/planning/project-plan.md` | Project plan |
| `docs/planning/backlog/*.md` | Issue-ready backlog per track |
| `docs/operations/cost-model.md` | Cost model |
| `docs/adr/*.md` | Architecture decision records |
| `docs/reviews/*.md` | Reviews and their resolutions |

---

## 7. Addendum A — decisions from PRD review (2026-12-15)

Gaps found while writing the PRD, resolved by the Head of Engineering. These are as authoritative as sections 2–6.

**D21 — Stock shortage on submit.** No backorders in the MVP. If available stock (on_hand − reserved) cannot cover a line at submit, the submit is refused with `STOCK_INSUFFICIENT` listing the short lines; clients offer "reduce to available". Portal shows availability hints before checkout.

**D22 — Open orders in the credit check.** Value of orders in `ACCEPTED`, `PICKING`, `PACKED` and `DISPATCHED` (not yet invoiced).

**D23 — Possible duplicate.** Same retailer, same products and quantities, submitted within 10 minutes (any channel), previous order not cancelled → `ON_HOLD` with `POSSIBLE_DUPLICATE` in `hold_reasons`. Technical retries are handled by idempotency keys, not by this rule.

**D24 — Delivery returns post at trip check-in.** Driver confirmation posts the `INVOICE` for delivered value. Undelivered goods stay "on the trip" until the Warehouse manager checks the trip in; `DELIVERY_RETURN` movements post at check-in, and any count difference creates a discrepancy.

**D25 — Free goods after shortages.** At delivery, free quantity is recalculated as `floor(paid_delivered_qty / X) × Y`, capped at the free quantity picked; excess free units come back via `DELIVERY_RETURN` at check-in.

**D26 — Damaged returns.** Return lines have `condition` `GOOD` or `DAMAGED`. Both post `CUSTOMER_RETURN` on receipt; `DAMAGED` units are then written off by an `ADJUSTMENT_OUT` with reason `DAMAGED`, approved as part of the return. No quarantine location in the MVP.

**D27 — Returns flow.** Requested by retailer (portal) or recorded by driver/sales rep → approved or rejected by Warehouse manager or Owner → `RECEIVED` when goods arrive at the warehouse, which posts `CUSTOMER_RETURN` movements and the `CREDIT_NOTE` entry.

**D28 — Canonical states of other entities.**

| Entity | States |
|---|---|
| `pick_tasks` | `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` |
| `delivery_trips` | `PLANNED`, `DISPATCHED`, `RETURNED` (driver back), `CLOSED` (checked in), `CANCELLED` |
| `deliveries` | `PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED` |
| `returns` | `REQUESTED`, `APPROVED`, `REJECTED`, `RECEIVED` |
| `stock_adjustment_requests` | `PENDING`, `APPROVED`, `REJECTED` |
| `payments` | `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED` (Accountant-recorded payments are created `VERIFIED`) |
| `discrepancies` | `OPEN`, `RESOLVED` |
| `import_jobs` | `QUEUED`, `VALIDATING`, `FAILED`, `COMPLETED` |
| `otp_challenges` | `ACTIVE`, `VERIFIED`, `EXPIRED`, `LOCKED` |

**D29 — "Return" as a delivery action** means recording goods a retailer hands back during a visit; it creates a `returns` record (`REQUESTED`) whose goods travel on the trip and are received at check-in.

**D30 — Cycle counts (minimal).** A stock count screen records counted vs system quantity per product; each variance becomes a `stock_adjustment_requests` row with reason `CYCLE_COUNT` (columns `system_qty`, `counted_qty`). Stock accuracy metric = share of counted lines with no variance.

**D31 — Retailer notifications.** In-portal status only, plus an optional SMS when an order is `DISPATCHED` (tenant setting, counts toward the SMS cap). No email to retailers.

**D32 — Field cash collection.** Drivers and sales reps can record a cash or cheque collection (`payments` with `method`, `collected_by`), created `PENDING_VERIFICATION` until the Accountant confirms the handover.

**D33 — Receivables model.** Running balance per retailer in the MVP; no allocation of payments to specific invoices (open-item matching is post-MVP).

**D34 — Tax.** New table `tax_rates` (tenant, category code, rate). Products carry a tax category; tenant setting `prices_include_tax` (default `true`). Order lines store tax category, rate and computed tax amount. Statutory invoice formats are post-MVP.

**D35 — No self-approval of holds.** An `ON_HOLD` order must be approved by someone other than its creator, except the Owner.

**D36 — Opening imports after go-live** are not allowed; corrections use stock adjustments and receivable adjustments.

**D37 — Languages.** English **and Bangla ship at launch**.

**D38 — Confirmed defaults.** Tenant setting for retailer balance visibility in the portal (default on); one default price list per tenant; an order's warehouse is the retailer's route warehouse (staff may override).

**D39 — Over-the-counter returns.** When returned goods arrive at the warehouse outside a trip, the Warehouse manager marks the return `RECEIVED`.

**D40 — Hold reason codes.** `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`.

**D41 — Dispatch SMS default.** Off; the tenant Owner enables it in settings.

Canonical table list addition: `tax_rates`.

---

## 8. Addendum B — decisions from UX review (2026-12-15)

**D42 — Credit note timing.** `CREDIT_NOTE` posts when a return is `RECEIVED` (D27), not at approval.

**D43 — Returns recorded during a visit.** A driver- or rep-recorded return (D29) arrives at trip check-in as `REQUESTED`; the Warehouse manager approves and receives it in one step at check-in.

**D44 — Trip `RETURNED`.** Set by the driver's "Back at warehouse" action (blocked while offline actions are still queued); the Warehouse manager can set it if the driver cannot.

**D45 — Single-approver tenants.** Separation of duties applies whenever another user holds the approving permission. If the Owner is the only such user, the Owner may approve their own stock or receivable adjustment; the approval is flagged `SELF_APPROVED` in the audit log and listed in a weekly owner report.

**D46 — Staff without email.** Staff users may log in with phone + SMS one-time code instead of email + password (chosen per user by the Owner at invitation). Typical for drivers and warehouse staff. Uses the same OTP service and limits as D2.

**D47 — Sales reps on phones.** Sales-rep order pages get the same mobile budgets as the portal (D17). Order drafts autosave to the device (IndexedDB) and survive lost connectivity; submitting requires a connection because stock and credit are validated online. Full offline order capture is post-MVP.

**D48 — Free goods short at submit.** A shortage on a free-goods line does not refuse the submit: the free quantity is reduced to what is available and the user is told. D21 applies to paid lines only.

**D49 — Choosing between discount rules.** When several rules match a line, the one giving the largest discount value wins; `priority` breaks ties.

**D50 — Retailer-facing details.** Retailers see "Under review" for `ON_HOLD` orders, without the internal reason. Return window is a tenant setting `return_window_days` (default 7). Retailers reach their portal through the link in their invitation SMS; the subdomain is shown on the login screen for bookmarking.

**D51 — SMS cap priority.** One-time codes take priority. At 90% of a tenant's daily SMS cap, dispatch SMS stop; one-time codes continue to 100%, then stop, alerting the Owner and the platform team.

**D52 — Catalogues of record.** The API Design document is the single source for error codes and permission names; PRD and UX documents reference it.

---

## 9. Addendum C — decisions from API and database review (2026-12-15)

**D53 — Add-on role `ORDER_APPROVER`.** Permissions come only from roles. A sales rep who may approve held orders is given the add-on role `ORDER_APPROVER` (which grants `orders.approve`). Canonical roles add `ORDER_APPROVER`.

**D54 — Receivable adjustment requests.** New table `receivable_adjustment_requests` (`PENDING`, `APPROVED`, `REJECTED`, `self_approved` per D45). Approval posts the `ADJUSTMENT` entry to the append-only ledger.

**D55 — Jobs.** `import_jobs` states: `QUEUED`, `VALIDATING`, `FAILED`, `COMPLETED`, `CANCELLED`. New table `export_jobs`: `QUEUED`, `RUNNING`, `FAILED`, `COMPLETED`, `EXPIRED` (files deleted after 7 days).

**D56 — Rejected returns collected on a trip.** If a visit-recorded return is rejected at check-in, the goods are not restocked; a discrepancy of type `REJECTED_RETURN` is opened and the goods go back to the retailer on a later trip.

**D57 — Multiple hold reasons.** `orders.hold_reasons` is a `text[]` holding any of the D40 codes (`CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`); the API returns `holdReasons[]`. These exact codes are canonical — not `*_EXCEEDED` variants.

**D58 — Free-goods lines.** `BUY_X_GET_Y` parameters X and Y are in base units. A free line links to its paid line (`order_lines.parent_line_id`); D25 recalculation is per free line.

**D59 — Delivery action names.** Offline/online delivery actions are `CONFIRM` (line quantities including shortages), `FAIL`, `RETURN` (D29) and `COLLECT` (field cash/cheque collection, D32 — included in the offline queue).

**D60 — Remaining details.**
- The manual-discount cap applies to the manual discount only, taken after the rule discount.
- Platform admins sign in with email + password + TOTP (mandatory).
- A retailer user belongs to exactly one retailer (`retailer_users.user_id` unique).
- Warehouse staff and managers are scoped to assigned warehouses through new table `user_warehouses`; Owners see all.
- Cycle counts get header tables `stock_counts` (`DRAFT`, `SUBMITTED`, `CLOSED`) and `stock_count_lines`; variances still become `CYCLE_COUNT` adjustment requests (D30).
- Tenant states: `PROVISIONING`, `ACTIVE`, `SUSPENDED`, `CLOSED`.

Canonical table list additions: `receivable_adjustment_requests`, `export_jobs`, `user_warehouses`, `stock_counts`, `stock_count_lines`. Canonical roles add-on: `ORDER_APPROVER`.

---

## 10. Addendum D — decisions from database review (2026-12-15)

These ratify the choices made in the Database Design (its section 12) and close the last open points.

**D61 — Tables without `tenant_id`.** Only `tenants`, `platform_admins`, `shedlock` and global feature-flag defaults (held in the control plane). Everything else carries `tenant_id`.

**D62 — Database roles (extends D13).** Add a `platform_console` login role for the admin console (platform tables only). Archiving exports of old ledger partitions and outbox clean-up run through `TenantJobRunner` as `app`; `maintenance` only detaches and drops partitions; import/export workers are woken by outbox events.

**D63 — Audit actors.** `audit_log` records `actor_type` (`USER`, `SYSTEM`, `PLATFORM_ADMIN`) and `actor_label` (e.g. `system:reconciliation`) alongside the optional user id.

**D64 — Offline retention and invoices.** Idempotency records for offline delivery actions are kept 7 days. Invoice numbers are assigned when the delivery syncs; offline, the driver can show an unnumbered delivery receipt; the numbered delivery invoice is available after sync.

**D65 — Damaged write-off approval.** The approver of a return (and its damaged write-off) must differ from the person who recorded it, under the same sole-Owner exception and `SELF_APPROVED` flag as D45.

**D66 — Credit exposure.** Orders in `DELIVERY_FAILED` are excluded from open-order exposure (D22); if rescheduled to `PACKED` they count again.

**D67 — Cancelled orders and tenant lifecycle.** A pending delivery is deleted when its order is cancelled before dispatch (no financial effect). Cell moves and offboarding use `tenants.writes_frozen_until` and `closed_at` rather than extra states.

**D68 — Physical stock after short picks.** A short pick releases the reservation and opens a discrepancy. If the stock is genuinely missing, the Warehouse manager resolves the discrepancy with an `ADJUSTMENT_OUT` request; stock is never written off automatically.

**D69 — Stock accuracy metric.** Computed from `CLOSED` stock counts only; lines with unresolved variances are excluded until resolved.

**D70 — Tax rate validity and RTO wording.** `tax_rates` carry `valid_from`; the applied rate is snapshotted on each order line. RTO: 4 h for a full region failure at stage 1; 1 h target for restoring the database within the region (restore drill).
