| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Product Owner |
| **Version** | 1.2 |
| **Last updated** | 2026-12-15 |

**Change log:** 1.2 (2026-12-15) — applied Addendum B (D39–D52) and Addendum C (D53–D60): staff phone OTP, `ORDER_APPROVER` role, sole-Owner `SELF_APPROVED`, free goods reduced at submit, best-value discount rule, return window, check-in approve-and-receive, `REJECTED_RETURN`, receivable adjustment requests, export jobs, stock counts, warehouse scoping, delivery actions; permissions and error codes now reference the API design (D52). 1.1 (2026-12-15) — applied Addendum A decisions D21–D38 (stock shortage, duplicates, check-in returns, free goods, returns flow, entity states, cycle counts, dispatch SMS, field collection, tax, self-approval, languages); open questions reduced. 1.0 — first approved version.

# Product Requirements Document — Distributor Operations Platform (MVP)

A distributor-first operations platform covering orders, an inventory ledger, warehouse picking, dispatch and delivery, receivables and audit, with a lightweight, mobile-first ordering portal for retailers. It is multi-tenant SaaS and the distributor is the paying customer. The first market is FMCG distributors in Bangladesh and South Asia, and the product is built to go worldwide.

**Source of truth.** This PRD applies the decisions in [`docs/reviews/2026-12-15-cto-review-resolution.md`](../reviews/2026-12-15-cto-review-resolution.md) (D1–D20 and Addenda A–D, D21–D70). Where this document and that record disagree, the record wins. State names (including the entity states in D28, D55 and D60), movement types, role names and table names below are copied exactly from it. **Permission names and error, warning and hold-reason codes are defined only in [`docs/architecture/api-design.md`](../architecture/api-design.md)** (section 4.3 permissions, section 8 codes, D52); this PRD quotes them and does not define its own.

**Product principle.** We sell operational control to distributors. We are not building another shopping app for retailers.

---

## 1. Problem, target customers and personas

### 1.1 Problem

FMCG distributors in Bangladesh and South Asia run high-volume, low-margin operations, usually on paper order books, spreadsheets and phone calls:

- **Orders get lost, duplicated or keyed in wrong** between the sales rep's notebook, the office and the warehouse.
- **Nobody trusts the stock figures.** Totals are overwritten by hand and nobody records who moved stock or why. The result is overselling, write-offs and theft that nobody notices.
- **Picking and delivery are not linked to the order.** Short picks, refusals and failed deliveries come back as verbal reports, so the accounts never match.
- **Receivables are tracked in a separate ledger book.** Credit limits are applied by memory, so overdue retailers keep getting goods.
- **Owners have no live view** of sales, stock, dues and exceptions.

### 1.2 Target customers

| Segment | Description |
|---|---|
| Primary (paying) | FMCG distributors with roughly 5–100 staff, 1–3 warehouses, 200–5,000 retail outlets served on fixed routes (beats), and order volume from hundreds to a few thousand orders a day. |
| Secondary (non-paying users) | Retailers served by those distributors: small grocery shops, pharmacies and general stores. Portal access is included in the distributor's subscription. |
| Initial geography | Bangladesh first, then South Asia. The data model supports any country, currency, time zone and language. |
| Design partner | One distributor signed before Sprint 1 (D19). They see a demo every sprint and, with consent, their data is used to build realistic test data. |

### 1.3 Operating context (applies to every requirement)

- **Devices.** Field staff and retailers use low-end Android phones (2–3 GB RAM, small screens, old Chrome). Office staff use shared desktops or laptops. Warehouse staff may use tablets or phones.
- **Connectivity.** Mobile data is patchy and slow outside city centres. Delivery staff regularly lose signal on their routes. Field-facing pages must work on slow 4G or fast 3G (D17), and delivery pages must work offline (D9).
- **Identity.** Most retailers, and many drivers and warehouse staff, have a phone number but **no email address**. Retailer login is phone number plus SMS one-time code (D2); staff can be invited to use the same phone + OTP login instead of email + password (D46). Retailers reach their portal through the link in their invitation SMS (D50).
- **Literacy and language.** Many field users prefer Bangla. English and Bangla both ship at launch (D37). Screens need clear icons, large touch targets and few words.
- **Business practice.** Credit sales are normal. Payment is cash, cheque or mobile money, often collected in the field by drivers and reps, and recorded manually or as references (no payment gateway in the MVP). Distributors run trade schemes such as "buy 10 get 1 free".

### 1.4 Personas

| Role | Persona | Main jobs | Key pain today |
|---|---|---|---|
| **Owner/Admin** | Rahim, 45, owns the distributorship. Uses a laptop in the office and a phone on the move. | See sales, stock, dues and exceptions; set prices, schemes and credit limits; manage staff; approve exceptions. | Cannot see the business without phoning managers; suspects stock leakage. |
| **Sales representative** | Sumon, 27, visits 30–40 shops a day on his assigned routes. Uses a low-end Android phone; drafts must survive lost signal (D47). | Capture orders quickly at the shop; check price, scheme and availability; follow up on orders. | Writes orders on paper and phones them in; promises stock that is not there. |
| **Warehouse staff** | Karim, 32, picks and packs in a busy warehouse. Uses a shared tablet. | Receive stock; pick and verify quantities; pack; record shortages. | Works from handwritten lists; shortages are never recorded. |
| **Warehouse manager** | Nasir, 38, runs the warehouse and plans the vans. | Assign pick work; plan and dispatch trips; approve adjustments and returns; review discrepancies. | Cannot tell why stock does not match; plans vans by hand. |
| **Delivery staff** | Jamal, 30, drives a van on a route. Uses a low-end Android phone with patchy signal. | See today's trip; confirm what was delivered, short, refused or failed; record returns; record cash collected. | Paper delivery challans come back torn or missing; disputes with shops. |
| **Accountant** | Farhana, 34, keeps the books. Uses an office desktop. | Record payments; verify retailer payment references and field cash handovers; maintain retailer balances; raise adjustments for Owner approval. | Reconciles three notebooks by hand; credit limits are not enforced. |
| **Retailer user** | Mita, 40, runs a grocery shop. Has an Android phone and no email. | Order between rep visits; see prices and schemes; track orders; see dues; report payments and problems. | Has to wait for the rep's visit; disputes over what was ordered and owed. |
| **Platform admin** | Our operations staff, in the control plane only; signs in with email, password and mandatory TOTP (D60). | Create distributor workspaces and their first Owner; monitor platform health. | No access to tenant business data. |

---

## 2. Goals, non-goals and success metrics

### 2.1 Goals

1. A distributor can run its whole order-to-cash flow in one traceable system: order → reserve → pick → pack → dispatch → deliver → invoice → payment.
2. Stock is never oversold and every change is explainable. Every stock change is a movement that records who did it, when and why.
3. Orders are captured fast by sales reps, or by retailers through the portal. Orders are never lost or duplicated.
4. Credit limits are enforced automatically against a real receivables balance (D4).
5. Exceptions (short picks, short or failed deliveries, adjustments, returns) are recorded with reasons and reviewed.
6. A new distributor can go live within one day by importing CSV files (D6).
7. Each distributor's data is strictly isolated, and the platform scales to ~100 distributors in one cell (Stage 1).

### 2.2 Non-goals for the MVP

- A consumer or retailer marketplace, or anything that lets one distributor see another's retailers.
- A full accounting system or general ledger. Receivables are minimal: they exist only to support credit control and reconciliation.
- Statutory tax compliance (for example VAT forms such as Mushak in Bangladesh).
- Full offline mode for any role other than Delivery staff.
- Advanced warehouse management: bins, waves, batch or expiry tracking.

### 2.3 Success metrics (D20)

All targets are **initial**. They will be validated with the design partner during Sprints 1–4 and confirmed at pilot start (week 21). Each metric is measured per tenant and in aggregate.

| # | Metric | Definition | Initial target | Measured |
|---|---|---|---|---|
| M-1 | Tenant onboarding time | Time from workspace creation to first accepted order, with catalogue, retailers, routes, opening stock and opening balances imported | < 1 working day | Per new tenant |
| M-2 | Staff order capture time | Median time from "new order" to `SUBMITTED` for a sales rep (about 10 lines) | < 2 minutes | Weekly, from client timing events |
| M-3 | Portal order time | Median time for a retailer to go from opening the catalogue to `SUBMITTED` on a mid-range phone over slow 4G | < 2 minutes | Weekly |
| M-4 | Stock accuracy | Share of counted lines on cycle counts with no variance (system qty = counted qty) (D30) | ≥ 98% by end of pilot | Each cycle count (at least monthly) |
| M-5 | Discrepancy rate | Discrepancies (short pick + short delivery + failed delivery) per 100 order lines | Falling month on month during pilot; baseline taken in month 1 | Monthly |
| M-6 | Portal adoption | % of orders with source = portal | ≥ 20% by end of pilot (week 28) | Weekly |
| M-7 | Staff engagement | Weekly active staff users ÷ active staff users, per tenant | ≥ 80% | Weekly |
| M-8 | Retailer engagement | Weekly active retailer users per tenant | Tracked; target set after month 1 of pilot | Weekly |
| M-9 | Credit control | % of orders that exceed the credit limit and reach `ACCEPTED` without an approval | 0% | Continuous |
| M-10 | Pilot satisfaction | Net Promoter Score from Owner/Admin and Warehouse manager users of pilot tenants | ≥ 30 | End of pilot |
| M-11 | Order integrity | Duplicate orders created by retries or double submit | 0 | Continuous |

---

## 3. Scope

### 3.1 In scope for the MVP

| Area | Included |
|---|---|
| Tenancy and onboarding | Platform admin creates a workspace and its first Owner; tenant states `PROVISIONING`, `ACTIVE`, `SUSPENDED`, `CLOSED` (D60); tenant settings; go-live date; CSV imports for categories, products, retailers, routes, price lists, opening stock and opening retailer balances, with opening imports only before go-live (D6, D36). |
| Identity and access | Staff log in with email and password, or phone and SMS OTP if the Owner chooses so at invitation (D46); retailer users log in with phone and SMS OTP (D2); platform admins use TOTP (D60); invitations (email or SMS); password reset; role-based permissions incl. the `ORDER_APPROVER` add-on role (D53); warehouse scoping for warehouse roles (D60); secure sessions across tenant subdomains (D12). |
| Catalogue | Two-level categories, products with optional barcode, tax category, base unit plus pack units with conversion factors, warehouses (D7); tax rates per category (D34). |
| Routes and retailers | Routes with visit weekdays and a warehouse; each retailer on one route; sales reps assigned to routes; credit limits (D5). |
| Pricing and schemes | Price lists (per retailer, else tenant default); `PERCENT`, `FLAT_PER_UNIT` and `BUY_X_GET_Y` (same product) rules; capped manual line discount (D3). |
| Orders | Canonical state machine, validation, holds, approval, edit and cancel rules, idempotent creation, status history. |
| Inventory | Append-only ledger with the canonical movement types; balances per warehouse; goods receipt; adjustments with separation of duties; cycle counts with `stock_counts` (D30, D60); nightly reconciliation. |
| Warehouse | Pick tasks, picking with verification, short picks, packing. |
| Dispatch and delivery | Delivery trips by route, dispatch board, offline-capable delivery PWA (D9), full, partial and failed delivery, free-goods recalculation (D25), trip check-in (D24), rescheduling. |
| Returns | Return requests from retailers, drivers or sales reps; approval; receipt at the warehouse; damaged write-off; credit notes (D26, D27, D29). |
| Receivables | `receivable_entries` ledger, receivable adjustment requests (D54), running `retailer_balances` (D33), payments, retailer-submitted payment references, field cash and cheque collection by drivers and reps (D32), credit check on submit (D4). |
| Audit and discrepancies | Audit entry for every state change; discrepancy records and how they are resolved. |
| Dashboard and reports | Owner dashboard; operational reports; CSV export through background export jobs (D55); weekly owner report of self-approvals (D45). |
| Notifications | In-app notifications; email to staff; SMS for OTP; optional SMS to retailers when an order is `DISPATCHED` (D31). |
| Retailer portal | Mobile-first PWA: catalogue with own prices and schemes, cart, order, track, balance and delivery invoices, payment reference, return request. |

### 3.2 Out of scope for the MVP (planned later)

| Item | Note |
|---|---|
| Statutory tax invoices and VAT forms | Order lines store tax category, rate and amount (D34); statutory formats are added per market (D4). |
| Payment gateways and mobile-money integration | Payments are recorded manually or as references (D4). |
| Slab, cross-product and stacked schemes | One best rule per line in the MVP (D3). |
| Native Android app | Delivery and portal are PWAs. |
| WhatsApp order intake | A later channel that feeds the same order workflow. |
| Batch and expiry tracking, serial numbers, bin locations, quarantine stock | Not in the MVP (D26). |
| Automatic pick-list generation, low-stock alerts, escalations | Workflow automation comes after the core records are reliable. |
| Full offline for roles other than Delivery staff | D9. Sales reps get device-saved drafts but must be online to submit (D47). |
| Multiple cells or regions, global control plane | The architecture is ready, but the MVP is Stage 1 with one cell (D14). |
| Subscription billing for distributors | Handled manually during the pilot. |
| Purchase orders to principals or suppliers | Goods receipt is recorded without a purchase order. |
| Backorders | A submit with insufficient stock is refused (D21). |
| Open-item matching of payments to invoices | Running balance only (D33). |
| Email to retailers | D31. |
| Retailer accounts shared across distributors | One retailer account per distributor. |

---

## 4. Functional requirements

Requirements are written as user stories. **Must** means the MVP does not ship without it. **Should** means it is planned for the MVP but can be cut in favour of the buffer (D1). Given/When/Then criteria are written for the high-risk requirements.

### 4.1 Epic TEN — Tenancy and onboarding

| ID | Story | Priority |
|---|---|---|
| TEN-001 | As a **Platform admin** I want to create a distributor workspace (name, subdomain, country, time zone, default currency, locale) and invite its first Owner, and to move it through `PROVISIONING`, `ACTIVE`, `SUSPENDED` and `CLOSED` (D60), so that a new customer can start and be managed through its life. | Must |
| TEN-002 | As an **Owner/Admin** I want to manage tenant settings (go-live date, manual-discount cap, retailer balance visibility in the portal (default on), `prices_include_tax` (default `true`), dispatch SMS to retailers (default off, D41), `return_window_days` (default 7, D50), daily SMS spend cap, delivery invoice prefix, default price list), so that the system matches how my business runs. | Must |
| TEN-003 | As an **Owner/Admin** I want to import categories, products, retailers, routes and price lists from CSV templates, so that I can go live in under a day. | Must |
| TEN-004 | As an **Owner/Admin**, **Warehouse manager** (opening stock) or **Accountant** (opening balances) I want to import opening stock per warehouse and opening retailer balances from CSV before my go-live date, so that the system starts from my real position. | Must |
| TEN-005 | As the **user who started an import** I want to download a row-level error report for a failed import, and to cancel a job while it is `QUEUED` or `VALIDATING`, so that I can fix the file and try again. | Must |
| TEN-006 | As an **Owner/Admin** I want to set up warehouses, so that stock and routes are tied to a physical site. | Must |

**Acceptance criteria**

- **TEN-003/004 (all-or-nothing).** *Given* a CSV with 1,000 rows where row 412 has an unknown category code, *when* the import job runs, *then* no rows are saved, the `import_jobs` record ends `FAILED`, and the error report lists row 412 with the column and reason.
- **TEN-003/004 (background).** *Given* a valid 10,000-row product file, *when* it is uploaded, *then* the upload returns at once with a job id, the job moves `QUEUED` → `VALIDATING` → `COMPLETED` (or `FAILED`, or `CANCELLED` if the user cancels it, D55) in the background, and the Owner is notified when it finishes.
- **TEN-004 (window).** *Given* the tenant's go-live date has passed, *when* anyone uploads opening stock or opening balances, *then* the import is refused with `OPENING_IMPORT_AFTER_GO_LIVE` and the user is pointed to stock adjustments and receivable adjustments instead (BR-040, D36).
- **TEN-004 (posting).** Opening stock posts one `OPENING_BALANCE` stock movement per product and warehouse. Opening balances post one `OPENING_BALANCE` receivable entry per retailer.
- **TEN-001 (isolation).** A user of tenant A gets "not found" for every record of tenant B, on every endpoint.
- **TEN-001 (suspension).** *Given* a tenant is `SUSPENDED`, *when* any of its users calls the API, *then* the request is refused with `TENANT_SUSPENDED`; data is kept.

### 4.2 Epic IAM — Identity and access

| ID | Story | Priority |
|---|---|---|
| IAM-001 | As a **staff user** I want to log in with email and password, or with phone and an SMS code if my Owner set me up that way (D46), so that I can reach my workspace securely even without email. | Must |
| IAM-002 | As an **Owner/Admin** I want to invite staff with one or more roles, choosing per user between email + password and phone + OTP login (D46), so that drivers and warehouse staff without email can join. | Must |
| IAM-003 | As a **staff user with email login** I want to reset a forgotten password by email, so that I am not locked out. | Must |
| IAM-004 | As an **Owner/Admin** I want to change roles, give a sales rep the add-on role `ORDER_APPROVER` (which grants `orders.approve`, D53), and deactivate users, so that access matches responsibilities. Permissions come only from roles. | Must |
| IAM-005 | As a **Retailer user** I want to log in with my phone number and an SMS code, so that I do not need an email or a password. | Must |
| IAM-006 | As an **Owner/Admin** or **Sales representative** (retailers on my routes) I want to add retailer users (name, phone) to a retailer account and have an invitation SMS with the portal link sent to them (D50), so that shop staff can order. A retailer user belongs to exactly one retailer (D60). | Must |
| IAM-009 | As a **user** I want to use the app in English or Bangla and switch at any time, so that I can work in my preferred language (D37). | Must |
| IAM-007 | As any **user** I want to log out on this device or on all devices, so that a lost phone does not expose data. | Must |
| IAM-008 | As an **Owner/Admin** I want to see the users list with last login, so that I can spot unused or suspicious accounts. | Should |
| IAM-010 | As a **Platform admin** I want to sign in with email, password and a mandatory TOTP code (D60), so that the control plane is protected. | Must |
| IAM-011 | As an **Owner/Admin** I want to assign Warehouse staff and Warehouse managers to one or more warehouses (`user_warehouses`, D60), so that they see and act only on their warehouses. Owners see all. | Must |

**Acceptance criteria**

- **IAM-005 (OTP).** The same OTP service and limits apply to staff phone login (D46). *Given* a retailer user with phone +8801XXXXXXXXX, *when* they request a code, *then* an `otp_challenges` record is created `ACTIVE` and a 6-digit code is sent by SMS. It becomes `VERIFIED` on the correct code, `EXPIRED` after 5 minutes and `LOCKED` after 5 wrong attempts, and a resend is allowed only after 60 seconds (BR-050).
- **IAM-005 (unknown phone).** *Given* a phone number that is not a retailer user of this tenant, *when* a code is requested, *then* the response looks the same as for a known number and no SMS is sent (no account enumeration).
- **IAM-005 (SMS fallback).** *Given* the primary Bangladesh SMS gateway fails, *when* a code is requested, *then* the international fallback provider sends it. If both fail, the user sees `SMS_DELIVERY_FAILED`.
- **IAM-005 (portal entry, D50).** The invitation SMS links to the tenant's portal, and the login screen shows the tenant subdomain so the retailer can bookmark it.
- **IAM-001 (lockout).** Repeated failed logins are rate-limited and the account is temporarily locked (`AUTH_ACCOUNT_LOCKED`). Both events are audited.
- **IAM-011 (scoping).** *Given* Karim is assigned only to warehouse W1, *when* he opens a pick task or stock balance of W2 by id, *then* he gets "not found".
- **Sessions (D12).** A refresh token issued for tenant A is rejected on tenant B's host. State-changing requests without a valid `X-CSRF-Token` or with a foreign `Origin` are rejected.

### 4.3 Epic CAT — Catalogue

| ID | Story | Priority |
|---|---|---|
| CAT-001 | As an **Owner/Admin** or **Warehouse manager** I want to manage two-level categories, so that the catalogue is easy to browse and discount rules can target a category. | Must |
| CAT-002 | As an **Owner/Admin** or **Warehouse manager** I want to create products with SKU, name, category, optional barcode, base unit and status, so that they can be sold and stocked. | Must |
| CAT-003 | As an **Owner/Admin** or **Warehouse manager** I want to define pack units with conversion factors (e.g. case = 24 pieces), so that staff and retailers can order in cases or pieces. | Must |
| CAT-004 | As a **Warehouse staff** member I want to find a product by scanning or typing its barcode, so that picking and receiving are fast and accurate. | Should |
| CAT-005 | As an **Owner/Admin** or **Warehouse manager** I want to archive a product instead of deleting it, so that history stays intact. | Must |
| CAT-006 | As an **Owner/Admin** I want to maintain tax rates per tax category (`tax_rates`) and set each product's tax category, so that order lines carry the right tax (D34). | Must |

**Rules.** SKU is unique per tenant. A barcode is optional but unique per tenant when present. Quantities are stored as integers in the base unit, so loose goods use grams or millilitres as the base (D7). An archived product cannot be added to new orders but stays visible on existing ones.

### 4.4 Epic RTE — Routes and retailers

| ID | Story | Priority |
|---|---|---|
| RTE-001 | As an **Owner/Admin** I want to create routes (code, name, warehouse, visit weekdays), so that retailers, reps and deliveries are organised by beat. | Must |
| RTE-002 | As an **Owner/Admin** I want to assign sales reps to routes, so that each rep sees only the retailers on their routes. | Must |
| RTE-003 | As an **Owner/Admin**, or a **Sales representative** for retailers on my routes, I want to create and edit retailers (code, name, phone, address, route, status), so that orders go to the right account. | Must |
| RTE-006 | As an **Owner/Admin** or **Accountant** I want to set a retailer's credit limit and price list, so that terms are controlled by finance, not by sales. | Must |
| RTE-004 | As a **Sales representative** I want to see today's retailers for my routes, based on visit weekdays, so that I can plan my visits. | Must |
| RTE-005 | As a **Sales representative** I want to see a retailer's balance, credit headroom and recent orders before taking an order, so that I do not promise what will be held. | Must |

**Acceptance criteria**

- **RTE-002.** *Given* Sumon is assigned to routes R1 and R2, *when* he searches retailers, *then* he sees only retailers on R1 and R2. Opening a retailer on R3 by its id returns "not found".
- Each retailer belongs to exactly one route. Moving a retailer to another route takes effect for new orders only.

### 4.5 Epic PRC — Pricing and schemes

| ID | Story | Priority |
|---|---|---|
| PRC-001 | As an **Owner/Admin** I want to maintain price lists and their items per product and unit, so that each retailer gets its negotiated prices. | Must |
| PRC-002 | As an **Owner/Admin** I want to assign a price list to a retailer, with the tenant's one default price list used otherwise (D38), so that pricing is automatic. | Must |
| PRC-003 | As an **Owner/Admin** I want to create discount rules (`PERCENT`, `FLAT_PER_UNIT`, and `BUY_X_GET_Y` with X and Y in base units, D58) targeting a product or category, for one price list or all retailers, with validity dates and priority, so that I can run trade schemes. | Must |
| PRC-004 | As a **Sales representative** I want to apply a manual line discount, so that I can close a sale within the limits set by my Owner. | Must |
| PRC-005 | As a **Sales representative** or **Retailer user** I want to see the resolved price, the applied scheme and any free goods before I submit, so that there are no surprises. | Must |

**Acceptance criteria**

- **PRC-003 (best rule).** *Given* two valid rules on a product, 5% and a flat 3 BDT per unit, *when* the line is priced, *then* exactly one rule applies: the one giving the larger discount value on that line, with `priority` breaking ties (BR-011, D49). There is no stacking.
- **PRC-003 (free goods).** *Given* a `BUY_X_GET_Y` rule "buy 10 get 1" on product P, *when* a line orders 25 of P, *then* a separate line for 2 of P is added with `is_free = true`, price 0 and a link to its paid line (`parent_line_id`, D58), and that line reserves stock when the order is accepted. At delivery the free quantity is recalculated from the paid quantity delivered (BR-013, D25).
- **PRC-004 (cap).** *Given* the tenant cap is 5%, *when* a rep enters a 7% manual discount and submits, *then* the order goes to `ON_HOLD` with hold reason `DISCOUNT_CAP`. The cap applies to the manual discount only, taken after the rule discount (D60).

### 4.6 Epic ORD — Orders

States, transitions and stock effects follow the canonical state machine exactly (section 3 of the decisions record). It is repeated here for readers:

| From | To | Trigger / who | Stock effect |
|---|---|---|---|
| `DRAFT` | `SUBMITTED` | Sales rep or retailer submits | — |
| `SUBMITTED` | `ACCEPTED` | Automatic when all validations pass | `RESERVE` |
| `SUBMITTED` | `ON_HOLD` | Automatic when a soft rule fails (credit, discount cap, possible duplicate); `hold_reasons` set (D57) | — |
| `ON_HOLD` | `ACCEPTED` | Owner, or sales rep with `orders.approve` | `RESERVE` |
| `ON_HOLD` / `SUBMITTED` | `REJECTED` | Owner or approver, reason required | — |
| `ACCEPTED` | `PICKING` | Pick task started | — |
| `PICKING` | `PACKED` | Picking and packing confirmed; short picks recorded | `RELEASE` for short-picked qty |
| `PACKED` | `DISPATCHED` | Trip dispatched by Warehouse manager | `DISPATCH` |
| `DISPATCHED` | `DELIVERED` | Driver confirms all lines delivered | receivable `INVOICE` posted |
| `DISPATCHED` | `PARTIALLY_DELIVERED` | Driver confirms with shortages or refusals | `DELIVERY_RETURN` for undelivered qty; `INVOICE` for delivered value |
| `DISPATCHED` | `DELIVERY_FAILED` | Driver records failure with reason | `DELIVERY_RETURN` for all qty on return to warehouse |
| `DELIVERY_FAILED` | `PACKED` | Warehouse manager reschedules | `RESERVE` again for returned qty |
| `DELIVERY_FAILED` | `CANCELLED` | Warehouse manager or Owner | — |
| `DRAFT`, `SUBMITTED`, `ON_HOLD` | `CANCELLED` | Creator, approver or Owner | — |
| `ACCEPTED` | `CANCELLED` | Owner or Warehouse manager | `RELEASE` |
| `PICKING`, `PACKED` | `CANCELLED` | Warehouse manager only, reason required | `RELEASE` (put-away recorded) |

Addendum A refines the stock timing: `DELIVERY_RETURN` for undelivered, refused, failed or excess free units is posted when the Warehouse manager **checks the trip in**, not when the driver confirms (D24). The `INVOICE` is posted at driver confirmation.

| ID | Story | Priority |
|---|---|---|
| ORD-001 | As a **Sales representative** I want to create an order for a retailer on my routes by searching products by name, SKU or barcode, entering quantities in any pack unit, and seeing live price, scheme and availability on mobile pages that meet the portal's slow-network budgets (D47), so that I can capture orders at the shop in under 2 minutes. | Must |
| ORD-002 | As an **Owner/Admin** I want to create an order for any retailer (for example one taken by phone), and override the order's warehouse when needed, so that every channel goes through one workflow. | Must |
| ORD-003 | As a **Sales representative** or **Retailer user** I want to submit an order and have it validated and accepted automatically when all rules pass, so that the warehouse can start at once. | Must |
| ORD-004 | As an **Owner/Admin** or a **Sales representative with the `ORDER_APPROVER` add-on role** (permission `orders.approve`, D53) I want a review queue of `ON_HOLD` orders with all its hold reasons and the retailer's credit position, so that I can approve or reject them with a reason. Sales reps never see their own orders as approvable (D35). | Must |
| ORD-005 | As the **creator** of an order I want to edit it while it is in `DRAFT`, `SUBMITTED` or `ON_HOLD`, with re-validation on save, so that I can fix mistakes before fulfilment. | Must |
| ORD-006 | As an **authorised user** I want to cancel an order under the rules for its state, so that unwanted orders free their stock. | Must |
| ORD-007 | As any **staff user** I want to view orders by status, route, retailer, date and source, and see an order timeline built from `order_status_history`, so that I can follow up. | Must |
| ORD-008 | As a **user on a bad connection** I want a retried submit never to create a second order, so that orders are never duplicated. | Must |
| ORD-009 | As a **Sales representative** I want my order draft autosaved on my phone (IndexedDB) and kept through lost connectivity, and to save it as `DRAFT` and finish it later, so that an interrupted visit is not lost. Submitting needs a connection because stock and credit are checked online (D47). | Must |

**Acceptance criteria**

- **ORD-003 (happy path).** *Given* a retailer under its credit limit, all products active and priced, available stock for every line and no duplicate, *when* the order is submitted, *then* it moves `DRAFT` → `SUBMITTED` → `ACCEPTED`, a `RESERVE` movement is written per line (free lines included), and both transitions appear in `order_status_history` and the audit log.
- **ORD-003 (credit hold).** *Given* a credit limit of 100,000, a current balance of 70,000 and open orders worth 20,000, *when* a 15,000 order is submitted, *then* it goes to `ON_HOLD` with `holdReasons` containing `CREDIT_LIMIT` and no stock is reserved (BR-001). If other soft rules also fail, every failing code is listed (D57).
- **ORD-003 (hard failure).** *Given* a line for an archived or unpriced product, *when* the order is submitted, *then* submission is refused with an error per line (e.g. `ORDER_PRODUCT_INACTIVE`, `PRICE_NOT_FOUND`) and the order stays `DRAFT` (BR-004).
- **ORD-003 (stock shortage, D21).** *Given* 30 units available and a paid line for 40, *when* the order is submitted, *then* submission is refused with `STOCK_INSUFFICIENT` listing the short lines and available quantities, the order stays `DRAFT`, and the client offers "reduce to available". There are no backorders (BR-005).
- **ORD-003 (free goods short, D48).** *Given* a free line needs 4 units but only 2 remain after the paid lines, *when* the order is submitted, *then* the submit is not refused: the free line is reduced to 2 and the response carries the warning `FREE_GOODS_REDUCED`, which the user sees.
- **ORD-003 (possible duplicate, D23).** *Given* retailer R submitted an order 6 minutes ago that is not cancelled, *when* an order with the same products and quantities is submitted for R through any channel, *then* it goes to `ON_HOLD` with `holdReasons` containing `POSSIBLE_DUPLICATE`. After 10 minutes the rule no longer applies (BR-006).
- **ORD-004.** *Given* an order `ON_HOLD` for credit, *when* the Owner approves it, *then* it moves to `ACCEPTED` and stock is reserved. If stock is no longer available, approval is refused with `STOCK_INSUFFICIENT`.
- **ORD-004 (no self-approval, D35).** *Given* Sumon holds `ORDER_APPROVER` and created an order that is `ON_HOLD`, *when* he tries to approve it, *then* the action is refused with `ORDER_SELF_APPROVAL`. Another approver or the Owner must approve. The Owner may approve their own orders (BR-024).
- **ORD-004 (reject).** Rejecting without a reason is not possible. The reason is shown to the creator and, for portal orders, to the retailer. While an order is `ON_HOLD`, retailers see only "Under review", never the hold reasons (D50).
- **ORD-005.** *Given* an order in `ACCEPTED`, *when* anyone tries to edit lines, *then* the edit is refused with `ORDER_NOT_EDITABLE`. Only cancellation under BR-021 is possible.
- **ORD-008.** *Given* the same `Idempotency-Key` is sent twice within 24 hours, *when* both requests arrive, *then* exactly one order exists and both responses return it.
- **Order numbers.** Each tenant has its own gap-tolerant, human-readable sequence (`order_counters`), unique within the tenant.

### 4.7 Epic INV — Inventory

| ID | Story | Priority |
|---|---|---|
| INV-001 | As **Warehouse staff** I want to record a goods receipt (warehouse, products, quantities, reference such as supplier challan), so that stock increases with a `RECEIPT` movement. | Must |
| INV-002 | As any **staff user with stock access** I want to see stock per warehouse as on hand, reserved and available, so that I know what can be sold. | Must |
| INV-003 | As a **Warehouse manager** I want a product's movement ledger showing type, quantity, reference, actor, approver, reason and time, so that every figure can be explained. | Must |
| INV-004 | As **Warehouse staff** or **Warehouse manager** I want to request a stock adjustment with a reason (count difference, damage, expiry, theft), so that corrections are recorded rather than overwritten. | Must |
| INV-005 | As a **Warehouse manager** or **Owner/Admin** I want to approve or reject adjustment requests that I did not raise, so that no one can change stock alone. | Must |
| INV-007 | As **Warehouse staff** or **Warehouse manager** I want to create a stock count for my warehouse (`stock_counts`: `DRAFT` → `SUBMITTED` → `CLOSED`, with `stock_count_lines`), enter counted quantities against the system quantity and submit it, so that each variance becomes an adjustment request with reason `CYCLE_COUNT` (D30, D60). | Must |
| INV-006 | As an **Owner/Admin** I want a nightly reconciliation that recomputes balances from movements and alerts me to any mismatch, so that drift is caught early. | Must |

**Acceptance criteria**

- **INV-005 (separation of duties).** *Given* Nasir requested an adjustment, *when* Nasir tries to approve it, *then* the action is refused with `ADJUSTMENT_SELF_APPROVAL`. Another Warehouse manager or the Owner must approve (BR-030).
- **INV-005 (sole approver, D45).** *Given* the Owner is the only active user who can approve adjustments, *when* the Owner approves their own request, *then* it is allowed, the audit entry is flagged `SELF_APPROVED`, and it appears in the weekly owner report (RPT-008).
- **INV-005 (posting).** Adjustment requests move `PENDING` → `APPROVED` or `REJECTED`. An approved adjustment posts `ADJUSTMENT_IN` or `ADJUSTMENT_OUT` and opens a discrepancy record. A rejected one posts nothing.
- **INV-007 (cycle count, D30).** *Given* the system shows 120 units of P and the counter enters 117, *when* the count is submitted, *then* a `stock_adjustment_requests` row with reason `CYCLE_COUNT`, `system_qty` 120 and `counted_qty` 117 is created `PENDING`. Lines with no variance create no request but count as accurate for metric M-4. The count is `CLOSED` when all its variance requests are decided.
- **Never oversold.** *Given* 10 units available, *when* 50 orders for 1 unit each are submitted at the same moment, *then* exactly 10 are accepted with reservations and none drive `reserved` above `on_hand`.
- **Ledger integrity.** `stock_movements` is append-only. `stock_balances` is updated in the same transaction as each movement, and `on_hand ≥ 0`, `reserved ≥ 0`, `reserved ≤ on_hand` always hold.

### 4.8 Epic WHS — Warehouse picking and packing

Pick task states: `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED` (D28).

| ID | Story | Priority |
|---|---|---|
| WHS-001 | As a **Warehouse manager** I want a pick task created (`PENDING`) for every `ACCEPTED` order and to assign tasks to staff, so that work is distributed and tracked. | Must |
| WHS-002 | As **Warehouse staff** I want a work queue of my pick tasks, sorted by route and trip date, on a tablet-friendly screen, so that I pick in the right order. | Must |
| WHS-003 | As **Warehouse staff** I want to start a pick task (task → `IN_PROGRESS`, order → `PICKING`), confirm the picked quantity per line by scan or entry, and record a reason for any shortage, so that shortages are visible. | Must |
| WHS-004 | As **Warehouse staff** I want to confirm packing (task → `COMPLETED`, order → `PACKED`), so that the order is ready for a trip. | Must |
| WHS-005 | As a **Warehouse manager** I want to cancel an order in `PICKING` or `PACKED` with a reason and record put-away (pick task → `CANCELLED` if not completed), so that stock goes back on the shelf correctly. | Must |

**Acceptance criteria**

- **WHS-003/004 (short pick).** *Given* a line of 48 pieces where only 40 are found, *when* staff record 40 picked with the reason "not on shelf" and confirm packing, *then* the order moves to `PACKED`, a `RELEASE` of 8 is written, a short-pick discrepancy is created (`OPEN`), and the line shows ordered 48 and picked 40 (BR-025).
- **WHS-003 (over-pick).** A picked quantity above the ordered quantity is refused.

### 4.9 Epic DLV — Dispatch and delivery

States (D28): `delivery_trips` — `PLANNED`, `DISPATCHED`, `RETURNED` (driver back), `CLOSED` (checked in), `CANCELLED`. `deliveries` — `PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED`. Delivery actions (online and offline, D59): `CONFIRM` (line quantities including shortages and refusals), `FAIL`, `RETURN` (D29) and `COLLECT` (field collection, D32). Warehouse staff and managers act only on trips of their assigned warehouses (D60).

| ID | Story | Priority |
|---|---|---|
| DLV-001 | As a **Warehouse manager** I want to create delivery trips (route, driver, vehicle note, date) in `PLANNED` and add `PACKED` orders to them, so that vans are loaded by route. | Must |
| DLV-002 | As a **Warehouse manager** I want a dispatch board by trip and to dispatch a trip (trip → `DISPATCHED`), moving all its orders to `DISPATCHED`, so that goods leaving the warehouse are recorded. | Must |
| DLV-003 | As **Delivery staff** I want to see my assigned trips and their orders, cached on my phone, so that I can work without signal. | Must |
| DLV-004 | As **Delivery staff** I want to confirm, per order, delivered quantities, shortages or refusals with reasons (`CONFIRM`), or a failed delivery with a reason (`FAIL`), so that the outcome is recorded at the shop. | Must |
| DLV-005 | As **Delivery staff** I want all my actions (`CONFIRM`, `FAIL`, `RETURN`, `COLLECT`) saved on the phone and synced automatically when I am back online, with a clear sync status, so that no work is lost. | Must |
| DLV-006 | As **Delivery staff** I want to record goods a retailer hands back from an earlier delivery (`RETURN`), so that a `returns` record is created in `REQUESTED` and the goods travel back on my trip (D29, RET-002). | Must |
| DLV-007 | As **Delivery staff** I want to record cash or cheque collected from a retailer (`COLLECT`), including offline, so that the money is tracked until I hand it over (D32, RCV-008). | Must |
| DLV-008 | As **Delivery staff** I want a "Back at warehouse" action (trip → `RETURNED`), blocked while offline actions are still queued, so that the manager knows the trip is ready for check-in. The Warehouse manager can set it if I cannot (D44). | Must |
| DLV-009 | As a **Warehouse manager** I want to check in a returned trip by counting the goods that came back (undelivered, refused, failed, excess free units and retailer returns), and approving and receiving visit-recorded returns in the same step (D43), so that `DELIVERY_RETURN` and return receipts post and the trip is `CLOSED` (D24). | Must |
| DLV-010 | As a **Warehouse manager** I want to reschedule (→ `PACKED`) or cancel each `DELIVERY_FAILED` order after check-in, so that orders are correct. | Must |
| DLV-011 | As a **Retailer user** or **Owner/Admin** I want a numbered delivery invoice for the delivered value, so that both sides agree what is owed. | Must |

**Acceptance criteria**

- **DLV-002.** *Given* a trip with 12 `PACKED` orders, *when* it is dispatched, *then* the trip and all 12 orders become `DISPATCHED`, `DISPATCH` movements reduce both `on_hand` and `reserved` by the packed quantities, and, if the tenant has dispatch SMS on, each retailer gets one SMS counted toward the SMS cap (D31). Dispatch SMS stop once the tenant reaches 90% of its daily cap (D51).
- **DLV-004 (full).** *Given* all lines delivered, *when* the driver confirms, *then* the delivery and order are `DELIVERED` and one `INVOICE` receivable entry for the delivered value is posted with a delivery invoice number.
- **DLV-004 (partial).** *Given* a retailer refuses 2 of 10 cases, *when* the driver confirms 8 with the refusal reason, *then* the order is `PARTIALLY_DELIVERED`, the `INVOICE` covers 8 cases, a short-delivery discrepancy is created, and the 2 cases stay "on the trip" until check-in (BR-026).
- **DLV-004 (free goods, D25).** *Given* a "buy 10 get 1" line with 20 paid and 2 free units picked, *when* the driver delivers 15 paid units, *then* the free quantity delivered is `floor(15 / 10) × 1 = 1` (never more than the free units picked), and the excess free unit returns at check-in. X and Y are in base units and the calculation runs per free line against its linked paid line (D58).
- **DLV-004 (failed).** *Given* the shop is closed, *when* the driver records a failure with a reason, *then* the delivery is `FAILED`, the order is `DELIVERY_FAILED`, and no invoice is posted.
- **DLV-009 (check-in, D24).** *Given* a `RETURNED` trip whose orders show 2 undelivered cases, *when* the Warehouse manager counts 2 cases back, *then* a `DELIVERY_RETURN` of 2 cases posts and the trip becomes `CLOSED`. *If* only 1 case is counted, *then* `DELIVERY_RETURN` posts for 1 and a discrepancy for the 1 missing case is created. A check-in that omits an expected product or collected return is refused (`TRIP_CHECK_IN_INCOMPLETE`).
- **DLV-009 (visit returns, D43, D56).** *Given* the trip carries a `REQUESTED` return recorded by the driver, *when* the Warehouse manager approves it at check-in, *then* it becomes `APPROVED` and `RECEIVED` in one step and posts `CUSTOMER_RETURN` and `CREDIT_NOTE`. *If* the manager rejects it, *then* the goods are not restocked, a discrepancy of type `REJECTED_RETURN` is opened, and the goods go back to the retailer on a later trip.
- **DLV-008 (back at warehouse, D44).** *Given* the driver still has 2 unsynced actions, *when* they tap "Back at warehouse", *then* the action is blocked until the queue is empty. Marking a trip returned while any delivery is still `PENDING` is refused (`DELIVERIES_UNRESOLVED`).
- **DLV-005 (offline).** *Given* the phone is offline, *when* the driver confirms three deliveries, *then* each action is stored in IndexedDB with an idempotency key and device time `occurred_at`. When the phone reconnects, the actions sync in order, the server records `received_at`, and resending an action has no extra effect.
- **DLV-005 (conflict).** *Given* an order was cancelled on the server while the driver was offline, *when* the driver's delivery action syncs, *then* server state wins, the action is not applied (`DELIVERY_INVALID_TRANSITION` or `DELIVERY_NOT_ASSIGNED`), the driver sees a notice, and a discrepancy is recorded for review.
- **Performance.** Delivery pages meet the D17 budget: LCP < 3 s on slow 4G / fast 3G and initial JS < 150 KB gzipped.

### 4.10 Epic RET — Returns

Returns after delivery are separate `returns` records. The order keeps its final delivery state. Return states: `REQUESTED`, `APPROVED`, `REJECTED`, `RECEIVED` (D28). Flow (D27): request → approve or reject → `RECEIVED` when the goods arrive at the warehouse, which posts the stock entries and the `CREDIT_NOTE` (D42). Returns recorded during a visit are approved and received in one step at trip check-in (D43). Goods arriving outside a trip are marked `RECEIVED` by the Warehouse manager (D39).

| ID | Story | Priority |
|---|---|---|
| RET-001 | As a **Retailer user** I want to request a return against a delivered order within the tenant's return window (`return_window_days`, default 7, D50) (products, quantities, reason, condition `GOOD` or `DAMAGED`), so that I can send back damaged or wrong goods. | Must |
| RET-002 | As **Delivery staff** or a **Sales representative** I want to record a return a retailer hands me, including offline for drivers, so that the goods and the claim travel together (D29). | Must |
| RET-003 | As a **Warehouse manager** or **Owner/Admin** I want to approve or reject a `REQUESTED` return with a reason, so that only valid returns are credited. | Must |
| RET-004 | As a **Warehouse manager** I want to mark an approved return `RECEIVED` when the goods arrive (at trip check-in or over the counter), so that stock and the retailer's balance are updated. | Must |
| RET-005 | As an **Accountant** I want a received return to post a `CREDIT_NOTE` automatically, so that the retailer's balance is reduced without double entry. | Must |

**Acceptance criteria**

- **RET-004/005.** *Given* an `APPROVED` return of 5 units at a delivered net price of 100, 4 `GOOD` and 1 `DAMAGED`, *when* it is marked `RECEIVED`, *then* a `CUSTOMER_RETURN` adds 5 to `on_hand`, an `ADJUSTMENT_OUT` with reason `DAMAGED` removes 1 (approved as part of the return), and a `CREDIT_NOTE` of 500 is posted. All entries reference the return (BR-035, BR-036, D26).
- **RET-003.** A rejected return posts nothing, and the reason is shown to whoever requested it. If the goods were already collected on a trip, D56 applies (`REJECTED_RETURN` discrepancy, goods returned to the retailer).
- **RET-001 (window).** *Given* `return_window_days` is 7 and the order was delivered 9 days ago, *when* the retailer requests a return in the portal, *then* it is refused with `RETURN_WINDOW_EXPIRED`.
- A return quantity can never exceed the delivered quantity, less any earlier approved or received returns for that order line (`RETURN_QUANTITY_EXCEEDS_DELIVERED`).

### 4.11 Epic RCV — Receivables and credit

Receivables are a **running balance** per retailer. Payments are not matched to specific invoices in the MVP (D33). Payment states: `PENDING_VERIFICATION`, `VERIFIED`, `REJECTED`; payments the Accountant records are created `VERIFIED` (D28).

| ID | Story | Priority |
|---|---|---|
| RCV-001 | As an **Accountant** I want each retailer's ledger (`OPENING_BALANCE`, `INVOICE`, `PAYMENT`, `CREDIT_NOTE`, `ADJUSTMENT`) and current balance, so that I know what is owed. | Must |
| RCV-002 | As an **Accountant** I want to record a payment (amount, date, method such as cash, cheque or mobile money, reference), created `VERIFIED`, so that the balance falls immediately. | Must |
| RCV-003 | As a **Retailer user** I want to submit a payment reference (e.g. a mobile-money transaction id), so that the distributor can credit me. | Must |
| RCV-004 | As an **Accountant** I want to verify or reject submitted payment references and field collections (`PENDING_VERIFICATION` → `VERIFIED` / `REJECTED`), so that only real payments reduce balances. | Must |
| RCV-005 | As an **Accountant** I want to raise a receivable adjustment request with a reason (`receivable_adjustment_requests`: `PENDING` → `APPROVED` / `REJECTED`, D54) for Owner approval, so that write-offs and corrections are controlled. | Must |
| RCV-006 | As an **Owner/Admin** or **Accountant** I want to set and change retailer credit limits (see RTE-006), so that credit risk is controlled. | Must |
| RCV-007 | As an **Owner/Admin** or **Accountant** I want an outstanding balances report by route and retailer, so that collection can be followed up. | Must |
| RCV-008 | As **Delivery staff** or a **Sales representative** I want to record a cash or cheque collection at the shop (method, amount, cheque details), so that the retailer gets credit once I hand the money over (D32). | Must |
| RCV-009 | As an **Accountant** I want a list of unverified field collections grouped by collector, so that I can confirm each handover. | Must |

**Acceptance criteria**

- **RCV-004.** *Given* a retailer submits a reference for 5,000, *when* it is `PENDING_VERIFICATION`, *then* the balance is unchanged. *When* the Accountant verifies it, *then* a `PAYMENT` entry of 5,000 is posted and `retailer_balances` is updated in the same transaction.
- **RCV-008 (field collection, D32).** *Given* Jamal collects 3,000 in cash, *when* he records it (`COLLECT`, also offline), *then* a `payments` row with `method` `CASH` and `collected_by` Jamal is created `PENDING_VERIFICATION` and the balance is unchanged. *When* the Accountant confirms the handover, *then* it becomes `VERIFIED` and a `PAYMENT` entry posts. Field collections accept only `CASH` or `CHEQUE` (`PAYMENT_METHOD_NOT_ALLOWED`).
- **RCV-005.** *Given* an Accountant raises an adjustment of −2,000, *when* the Owner approves it, *then* the request becomes `APPROVED` and an `ADJUSTMENT` entry is posted to the ledger. It posts nothing while `PENDING` or if `REJECTED` (BR-031). A requester approving their own request is refused with `RECEIVABLE_ADJUSTMENT_SELF_APPROVAL`, unless the D45 sole-Owner exception applies (then `self_approved` is set and the audit entry is flagged `SELF_APPROVED`).
- **Ledger integrity.** `receivable_entries` is append-only. Corrections are new entries and never edits.

### 4.12 Epic AUD — Audit and discrepancies

| ID | Story | Priority |
|---|---|---|
| AUD-001 | As an **Owner/Admin** I want every state-changing action recorded with actor, time, action, entity, before and after values, reason and request id, so that any change can be traced in under a minute. | Must |
| AUD-002 | As an **Owner/Admin, Warehouse manager or Accountant** (permission `audit.read`) I want to search the audit log by user, entity, action and date, including entries flagged `SELF_APPROVED`, so that I can investigate. | Must |
| AUD-003 | As a **Warehouse manager** (also readable by Owner/Admin, Warehouse staff and Accountant) I want a discrepancy list (short picks, short deliveries, failed deliveries, trip check-in count differences, approved adjustments including cycle counts, returns, rejected returns collected on a trip (`REJECTED_RETURN`, D56), offline sync conflicts) with quantities and reasons, so that I can review exceptions. | Must |
| AUD-004 | As a **Warehouse manager** or **Owner/Admin** I want to resolve a discrepancy (`OPEN` → `RESOLVED`) with a resolution note, so that open exceptions are closed with accountability. | Must |

**Acceptance criteria**

- Every state-changing endpoint writes exactly one audit entry. Background jobs record the actor `system:<job-name>` (D13).
- The audit log is append-only and cannot be edited or deleted through the product.

### 4.13 Epic RPT — Dashboard and reports

| ID | Story | Priority |
|---|---|---|
| RPT-001 | As an **Owner/Admin** (also Warehouse manager and Accountant, permission `dashboard.read`) I want a dashboard with today's orders by status, sales value, orders on hold, low available stock, open discrepancies and total outstanding receivables, so that I see the business at a glance. | Must |
| RPT-002 | As an **Owner/Admin** I want sales by route, sales rep, product and category for a date range, so that I can manage performance. | Must |
| RPT-003 | As a **Warehouse manager** I want stock on hand and movement summaries per warehouse, so that I can plan receipts and counts. | Must |
| RPT-006 | As a **Warehouse manager** or **Owner/Admin** I want a cycle count accuracy report (counted lines, lines with variance, accuracy %), so that metric M-4 is visible (D30). | Must |
| RPT-007 | As an **Accountant** I want a field collections report by collector and verification state, so that cash handovers are controlled (D32). | Must |
| RPT-004 | As a **user with read access to the data** I want to export orders, stock balances and receivables to CSV as a background export job (`export_jobs`: `QUEUED`, `RUNNING`, `FAILED`, `COMPLETED`, `EXPIRED`; files deleted after 7 days, D55), so that I can work with the data offline. | Must |
| RPT-008 | As an **Owner/Admin** I want a weekly report listing every `SELF_APPROVED` stock or receivable adjustment (D45), so that sole-approver exceptions stay visible. | Must |
| RPT-005 | As the **Product Owner** I want the success metrics M-1 to M-11 measurable from product data, so that the pilot can be judged. | Must |

The dashboard loads in under 2 seconds for the largest staging tenant. Reports use the tenant's time zone for business days.

### 4.14 Epic NTF — Notifications

| ID | Story | Priority |
|---|---|---|
| NTF-001 | As a **staff user** I want an invitation (email, or SMS for phone-login staff, D46) and password-reset emails, so that I can get access. | Must |
| NTF-002 | As a **staff user** I want in-app notifications for work that needs me (order on hold for approvers, pick task assigned, adjustment or return awaiting approval, payment reference or field collection to verify, receivable adjustment to approve, trip ready for check-in, import finished), so that nothing waits unseen. | Must |
| NTF-003 | As a **Retailer user** I want in-portal status updates for my orders (accepted, "Under review" for `ON_HOLD` without the internal reason, rejected, dispatched, delivered), so that I know what is happening (D50). | Must |
| NTF-004 | As a **staff user** I want email for key order status changes, according to my notification preferences, so that I can follow up away from the app. | Should |
| NTF-005 | As an **Owner/Admin** I want to turn on an SMS to the retailer when their order is `DISPATCHED`, so that shops are ready to receive goods (D31). | Must |

Notifications are sent through the transactional outbox, so each one is sent once even if a server restarts. SMS is used only for one-time codes, invitations (retailer users and phone-login staff) and the optional dispatch SMS; all count toward the tenant's daily SMS spend cap. **Cap priority (D51):** at 90% of the cap dispatch SMS stop; one-time codes continue to 100%, then stop (`OTP_DAILY_CAP_REACHED`) and the Owner and platform team are alerted. Retailers never receive email (D31).

### 4.15 Epic POR — Retailer portal

| ID | Story | Priority |
|---|---|---|
| POR-001 | As a **Retailer user** I want to browse the catalogue by category and search by name, seeing my own prices and active schemes, so that I can choose what to order. | Must |
| POR-002 | As a **Retailer user** I want a cart that persists on the server across devices and sessions, so that I can build an order over time. | Must |
| POR-003 | As a **Retailer user** I want to place an order from the cart, so that it enters the same order workflow with the source set to the portal. | Must |
| POR-004 | As a **Retailer user** I want to see my order history and a status timeline from submission to delivery, with `ON_HOLD` shown as "Under review" (D50), so that I can track orders. | Must |
| POR-005 | As a **Retailer user** I want to reorder a previous order in one tap, so that repeat ordering is fast. | Should |
| POR-006 | As a **Retailer user** I want to see my delivery invoices and outstanding balance, where my distributor has enabled it (tenant setting, default on — D38), so that I know what I owe. | Must |
| POR-007 | As a **Retailer user** I want to submit payment references and return requests (see RCV-003 and RET-001), so that I can settle and resolve issues without a phone call. | Must |
| POR-008 | As a **Retailer user** I want to switch between English and Bangla, so that I can use the portal in my language. | Must |

**Acceptance criteria**

- **POR-001.** Availability is shown as a hint (in stock / low / out of stock), never as exact quantities.
- **POR-003.** Portal orders follow the same validation, hold, credit, duplicate and idempotency rules as staff orders. Retailers cannot apply manual discounts (`ORDER_MANUAL_DISCOUNT_NOT_ALLOWED`). Hold reasons are never returned on portal endpoints (D50).
- **POR-003 (stock, D21).** *Given* a cart line exceeds available stock, *when* the retailer checks out, *then* the portal shows the short lines and offers "reduce to available"; nothing is backordered. A short free-goods line is reduced instead, with a visible `FREE_GOODS_REDUCED` notice (D48).
- **Portal entry (D50).** Retailers open the portal from the link in their invitation SMS; the login screen shows the tenant subdomain for bookmarking.
- **Isolation.** A retailer user sees only their own retailer's data within one distributor and cannot reach any staff endpoint.
- **Performance.** The portal meets the D17 budget: LCP < 3 s on slow 4G / fast 3G and initial JS < 170 KB gzipped. It is installable as a PWA, and no app store is needed.

---

## 5. Business rules

| ID | Rule |
|---|---|
| **Credit and validation** | |
| BR-001 | **Credit check on submit:** `current balance` (from `retailer_balances`) + `value of open orders` + `this order's value` ≤ `credit limit`. If not, the order goes to `ON_HOLD` with hold reason `CREDIT_LIMIT`. *Open orders* are this retailer's orders in `ACCEPTED`, `PICKING`, `PACKED` or `DISPATCHED`, i.e. not yet invoiced (D22). |
| BR-002 | The credit check runs again when an `ON_HOLD` order is edited and re-validated. An approver may accept an order that exceeds the credit limit; the approval and its reason are audited. |
| BR-003 | **Soft rules** (failure → `ON_HOLD`): `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE` (D40). An order carries **every** failing reason in `hold_reasons` / `holdReasons[]` (D57). Retailers see only "Under review" (D50). |
| BR-004 | **Hard rules** (failure → submit refused, order stays `DRAFT`): retailer active and on a route the submitter may access; every product active and priced on the resolved price list; quantities are positive integers in the base unit. |
| BR-005 | **Stock on submit (D21, D48):** if available stock (`on_hand − reserved`) in the order's warehouse cannot cover a **paid** line, the submit is refused with `STOCK_INSUFFICIENT` listing the short lines. A short **free-goods** line does not refuse the submit: it is reduced to what is available and the user is told (`FREE_GOODS_REDUCED`). Clients offer "reduce to available". There are no backorders in the MVP. The portal shows availability hints before checkout. |
| BR-006 | **Possible duplicate (D23):** same retailer, same products and quantities, submitted within 10 minutes through any channel, where the earlier order is not cancelled → `ON_HOLD` with `POSSIBLE_DUPLICATE`. Technical retries are handled by idempotency keys, not by this rule. |
| BR-007 | Order creation is idempotent per `Idempotency-Key` for 24 hours. |
| BR-008 | The order's warehouse is the warehouse of the retailer's route. Staff may override it; retailers may not (D38). |
| **Pricing, discounts, free goods and tax** | |
| BR-010 | Price resolution: the retailer's price list if it has one, otherwise the tenant's single default price list (D38). Prices are fixed on the order line at submit and re-resolved on every edit while editable. |
| BR-011 | Among `discount_rules` that are valid on the order date and match the line (product or category; the retailer's price list or all retailers), **exactly one** applies: the one giving the largest discount value on the line; `priority` breaks ties (D49). Rules never stack in the MVP. |
| BR-012 | `PERCENT` reduces the unit price by a percentage. `FLAT_PER_UNIT` reduces the unit price by a fixed amount, but never below zero. |
| BR-013 | `BUY_X_GET_Y` (same product only; X and Y in base units, D58): for every X units ordered, Y units are added free as a separate order line with `is_free = true`, price 0 and `parent_line_id` pointing to its paid line. Free lines reserve, pick and dispatch like any other line. **At delivery** the free quantity is recalculated as `floor(paid_delivered_qty / X) × Y`, capped at the free quantity picked, per free line against its paid line. Excess free units come back via `DELIVERY_RETURN` at trip check-in (D25, D58). |
| BR-014 | Manual line discount (staff only) is a percentage applied after the automatic rule. The cap applies to the manual discount only, not to the rule discount (D60). If any line's manual discount is above the tenant cap (`tenant_settings`, default 5%), the order goes to `ON_HOLD`. |
| BR-015 | Money is stored as integers in the currency's minor unit with an ISO 4217 code. BDT is the first currency. |
| BR-016 | **Tax (D34):** each product has a tax category; `tax_rates` holds a rate per tenant and category code. Each order line stores tax category, rate and the computed tax amount. With `prices_include_tax = true` (the default) the tax amount is extracted from the price; with `false` it is added on top. Statutory invoice formats are after the MVP. |
| **Edit, approve and cancel by state** | |
| BR-020 | Edits are allowed only in `DRAFT`, `SUBMITTED` and `ON_HOLD`, and every edit is re-validated. |
| BR-021 | Cancel rights: `DRAFT`, `SUBMITTED`, `ON_HOLD` — creator, approver or Owner. `ACCEPTED` — Owner or Warehouse manager (`RELEASE`). `PICKING`, `PACKED` — Warehouse manager only, reason required (`RELEASE`, put-away recorded). `DELIVERY_FAILED` — Warehouse manager or Owner. `DISPATCHED` and later cannot be cancelled. |
| BR-022 | Reject (`SUBMITTED` / `ON_HOLD` → `REJECTED`) and every cancel from `PICKING` onward require a reason. |
| BR-023 | Every order transition writes `order_status_history` and an audit entry. |
| BR-024 | **No self-approval of holds (D35):** an `ON_HOLD` order must be approved by someone other than its creator (`ORDER_SELF_APPROVAL`). The Owner is the only exception. Approvers are the Owner/Admin or a user with the add-on role `ORDER_APPROVER` (permission `orders.approve`, D53). |
| **Short pick, delivery and trip check-in** | |
| BR-025 | **Short pick:** the picked quantity may be less than ordered, with a reason. On `PACKED`, the short quantity is released (`RELEASE`) and a discrepancy is created. Short picks are not back-ordered; the retailer re-orders if needed. |
| BR-026 | **Short delivery** (shortage or refusal): the delivered quantity per line is recorded with a reason. The order becomes `PARTIALLY_DELIVERED`, the `INVOICE` (posted at driver confirmation) covers only the delivered value, and a discrepancy is created. The undelivered quantity stays on the trip until check-in. |
| BR-027 | **Failed delivery:** requires a reason (`FAIL` action). No invoice is posted. The goods stay on the trip until check-in; then the Warehouse manager reschedules (→ `PACKED`, `RESERVE` again) or cancels the order. |
| BR-028 | **Trip check-in (D24, D44):** a trip becomes `RETURNED` through the driver's "Back at warehouse" action (blocked while offline actions are queued) or by the Warehouse manager. When a trip is `RETURNED`, the Warehouse manager counts the goods that came back. `DELIVERY_RETURN` movements post for the counted quantity of undelivered, refused, failed and excess free goods; any count difference from the expected quantity creates a discrepancy. Returns carried on the trip are approved and received in one step, or rejected (BR-035). Rescheduling a failed order before check-in is refused (`ORDER_DELIVERY_RETURN_PENDING`). The trip then becomes `CLOSED`. |
| BR-029 | **Offline actions** (`CONFIRM`, `FAIL`, `RETURN`, `COLLECT`, D59): they are applied in `occurred_at` order per device. The idempotency key prevents double application, and server state wins on conflict. |
| **Separation of duties and approvals** | |
| BR-030 | Stock adjustments, including `CYCLE_COUNT` variances: **the requester cannot approve their own request** while another active user holds the approving permission (`ADJUSTMENT_SELF_APPROVAL`). Approvers are a Warehouse manager or the Owner/Admin. |
| BR-030a | **Sole-approver exception (D45):** if the Owner is the only active user who can approve, the Owner may approve their own stock or receivable adjustment; the approval is flagged `SELF_APPROVED` in the audit log and listed in the weekly owner report. |
| BR-031 | Receivable adjustments are raised by an Accountant as `receivable_adjustment_requests` with a reason and **approved by the Owner/Admin** (D54). Approval posts the `ADJUSTMENT` entry; `PENDING` and `REJECTED` requests post nothing. Self-approval is refused (`RECEIVABLE_ADJUSTMENT_SELF_APPROVAL`) except under BR-030a. |
| BR-032 | Retailer-submitted payment references and field collections reduce the balance only after an Accountant sets them to `VERIFIED`. Payments the Accountant records directly are created `VERIFIED`. |
| BR-033 | **Field collection (D32, D59):** Delivery staff and Sales reps can record cash or cheque collections (`payments` with `method` `CASH` or `CHEQUE` and `collected_by`); for drivers this is the `COLLECT` action and works offline. They are created `PENDING_VERIFICATION` until the Accountant confirms the handover. |
| **Returns and credit notes** | |
| BR-034 | A return can be requested by a Retailer user (portal) or recorded by Delivery staff or a Sales rep (D27, D29). It needs a delivered order line and a quantity no greater than the delivered quantity less earlier approved or received returns. Portal requests must be made within `return_window_days` of delivery (default 7, D50). |
| BR-035 | Returns move `REQUESTED` → `APPROVED` or `REJECTED` (Warehouse manager or Owner/Admin; rejection needs a reason and posts nothing) → `RECEIVED` when the goods arrive at the warehouse. **Receipt**, not approval, posts `CUSTOMER_RETURN` movements and a `CREDIT_NOTE` at the delivered net unit price (D42). Over-the-counter goods are received by the Warehouse manager (D39). Returns recorded during a visit arrive at check-in as `REQUESTED` and are approved and received in one step (D43); if rejected there, the goods are not restocked, a `REJECTED_RETURN` discrepancy opens and the goods go back to the retailer on a later trip (D56). |
| BR-036 | **Damaged returns (D26):** each return line has `condition` `GOOD` or `DAMAGED`. Both post `CUSTOMER_RETURN` on receipt; `DAMAGED` units are then written off by an `ADJUSTMENT_OUT` with reason `DAMAGED`, approved as part of the return. There is no quarantine location in the MVP. |
| BR-037 | The order keeps its final delivery state after a return. |
| **Receivables** | |
| BR-038 | `INVOICE` entries are posted only at delivery confirmation, for the delivered value, and carry a per-tenant delivery invoice number. They are not statutory tax invoices. |
| BR-039 | `receivable_entries` and `stock_movements` are append-only. `retailer_balances` and `stock_balances` are updated in the same transaction as the entry or movement. Receivables are a running balance per retailer; payments are not allocated to specific invoices (D33). |
| **Onboarding** | |
| BR-040 | Opening stock and opening balance imports are allowed **only before the tenant's go-live date**. After go-live they are refused (`OPENING_IMPORT_AFTER_GO_LIVE`); corrections use stock adjustments and receivable adjustments (D36). |
| BR-041 | Imports are validated in full and are all-or-nothing. A failed import saves nothing and produces an error report. |
| **Authentication and messaging** | |
| BR-050 | OTP (retailer users and phone-login staff, D46): 6 digits, 5-minute expiry, at most 5 attempts, resend after 60 seconds, rate limits per phone, per IP and per tenant, and a daily SMS spend cap per tenant. SMS cap priority (D51): at 90% of the cap dispatch SMS stop; one-time codes continue to 100%, then stop, alerting the Owner and the platform team. |
| BR-051 | A retailer user's phone is stored in E.164 format and is unique among the retailer users of a tenant. A retailer user belongs to exactly one retailer (D60). |
| BR-052 | Staff log in with email + password (Argon2id) or phone + OTP, chosen per user at invitation (D46). Staff email is unique per tenant. Platform admins use email + password + mandatory TOTP (D60). |
| BR-053 | Retailers receive in-portal notifications only, plus the invitation SMS with the portal link (D50) and an optional SMS when an order is `DISPATCHED` (tenant setting, default off, D41). These SMS count toward the SMS cap. Retailers never receive email (D31). |
| **Access scope** | |
| BR-054 | Permissions come only from roles; the add-on role `ORDER_APPROVER` grants `orders.approve` (D53). Permission names are defined in the API design (D52). |
| BR-055 | Warehouse staff and Warehouse managers see and act only on warehouses assigned to them (`user_warehouses`); Owners see all (D60). Sales reps are scoped to their routes and Delivery staff to their trips. Out-of-scope records return "not found". |

---

## 6. Roles and permissions

The role → permission map of record is section 4.3 of [`api-design.md`](../architecture/api-design.md) (D52); this table restates it as capabilities and must not drift from it. Permissions come only from roles (D53).

Role codes: `OWNER` (Owner/Admin), `SALES_REP`, `WAREHOUSE_STAFF`, `WAREHOUSE_MANAGER`, `DELIVERY_STAFF`, `ACCOUNTANT`, `ORDER_APPROVER` (add-on), `RETAILER_USER`, `PLATFORM_ADMIN`.

✓ = allowed. "s" = scoped: Sales rep to their routes' retailers; Delivery staff to their trips; Warehouse staff and managers to their assigned warehouses (D60). Retailer user always only their own retailer. Platform admin has **no access to tenant business data**. The Owner holds every staff permission; separation-of-duties rules (D35, D45, D65) still apply.

| Capability | Permission | Owner | Sales rep | WH staff | WH mgr | Delivery | Acct. | Order approver |
|---|---|---|---|---|---|---|---|---|
| Manage users, roles, warehouse assignments | `users.manage` | ✓ | | | | | | |
| View users | `users.read` | ✓ | | | ✓ | | | |
| Manage tenant settings | `settings.manage` | ✓ | | | | | | |
| Manage categories, products, units | `catalogue.manage` | ✓ | | | | | | |
| Manage warehouses | `warehouses.manage` | ✓ | | | ✓ | | | |
| Manage routes and route assignments | `routes.manage` | ✓ | | | | | | |
| Create and edit retailers and retailer users | `retailers.manage` | ✓ | s | | | | | |
| Set credit limit and price list | `retailers.credit.manage` | ✓ | | | | | ✓ | |
| Manage price lists, discount rules | `pricing.manage` | ✓ | | | | | | |
| Import catalogue, retailers, routes, price lists | `imports.catalogue` | ✓ | | | | | | |
| Import opening stock (before go-live) | `imports.opening-stock` | ✓ | | | ✓ | | | |
| Import opening balances (before go-live) | `imports.opening-balances` | ✓ | | | | | ✓ | |
| View orders | `orders.read` | ✓ | s | ✓ | ✓ | s | ✓ | |
| Create, edit, submit, cancel own pre-acceptance orders; manual discount up to cap | `orders.create` | ✓ | s | | | | | |
| Approve or reject held orders (never own, except Owner) | `orders.approve` | ✓ | | | | | | ✓ |
| Cancel `ACCEPTED` / `DELIVERY_FAILED` orders | `orders.cancel.accepted` | ✓ | | | ✓ | | | |
| Cancel `PICKING` / `PACKED` orders | `orders.cancel.fulfilment` | ✓ | | | ✓ | | | |
| Reschedule `DELIVERY_FAILED` → `PACKED` | `orders.reschedule` | ✓ | | | ✓ | | | |
| View stock and movements | `stock.read` | ✓ | ✓ | ✓ | ✓ | | ✓ | |
| Record goods receipt | `stock.receive` | ✓ | | ✓ | ✓ | | | |
| Request adjustment; run stock counts | `stock.adjust.request` | ✓ | | ✓ | ✓ | | | |
| Approve adjustment (not own, except D45) | `stock.adjust.approve` | ✓ | | | ✓ | | | |
| Assign pick tasks | `picking.assign` | ✓ | | | ✓ | | | |
| Pick and pack | `picking.perform` | ✓ | | ✓ | ✓ | | | |
| View trips | `trips.read` | ✓ | | ✓ | ✓ | s | | |
| Create, dispatch and check in trips | `trips.manage` | ✓ | | | ✓ | | | |
| Delivery actions `CONFIRM`, `FAIL`, `RETURN`; "Back at warehouse" | `deliveries.perform` | ✓ | | | ✓ | s | | |
| Request or record a return | `returns.request` | ✓ | s | | ✓ | s | | |
| Approve / receive returns | `returns.approve` / `returns.receive` | ✓ | | | ✓ / ✓ | | | |
| View receivables and balances | `receivables.read` | ✓ | s | | | | ✓ | |
| Record payments / verify payments and collections | `payments.record` / `payments.verify` | ✓ | | | | | ✓ / ✓ | |
| Field cash or cheque collection (`COLLECT`) | `payments.collect` | ✓ | s | | | s | | |
| Request receivable adjustment | `receivables.adjust` | ✓ | | | | | ✓ | |
| Approve receivable adjustment | `receivables.adjust.approve` | ✓ | | | | | | |
| View / resolve discrepancies | `discrepancies.read` / `discrepancies.resolve` | ✓ | | ✓ / | ✓ / ✓ | | ✓ / | |
| View audit log | `audit.read` | ✓ | | | ✓ | | ✓ | |
| Dashboard and reports | `dashboard.read` | ✓ | | | ✓ | | ✓ | |
| Export CSV | read permission of the data | ✓ | per data | per data | per data | | per data | |

**Retailer user** (portal permissions, scoped to their own retailer): `portal.catalogue.read`, `portal.cart.manage`, `portal.orders.create`, `portal.orders.read`, `portal.payments.submit`, `portal.returns.request`, `portal.account.read`.

**Platform admin** (control plane only): `platform.tenants.read`, `platform.tenants.manage` — create workspaces and their first Owner, change tenant state.

A user may hold several roles, and their permissions add up. The separation-of-duties rules (BR-024, BR-030, BR-031) apply even when one user holds both the requester and the approver role, with the sole-Owner exception in BR-030a.

---

## 7. Non-functional requirements (summary)

Full detail is in the system architecture, engineering standards and API design documents.

| Area | Requirement |
|---|---|
| Performance (D17) | Staff desktop pages: LCP < 2.5 s on broadband. Retailer portal and delivery pages: LCP < 3 s on slow 4G / fast 3G emulation; initial JS < 170 KB gzipped (portal) and < 150 KB (delivery routes). Sales-rep order pages get the same mobile budgets as the portal (D47). API: p95 < 300 ms for reads and < 500 ms for writes at planned peak. Budgets are enforced in CI. |
| Scale | Stage 1 (D14): one region, one cell; up to ~100 distributors, about 5,000 staff users, 50,000 retailer users and 100,000 orders a day. Load tested at 2x planned peak. |
| Availability | 99.5% monthly SLO for the MVP; 2+ API instances across availability zones; Multi-AZ PostgreSQL; zero-downtime deploys. |
| Data safety | Point-in-time recovery for 30 days (RPO 5 minutes); append-only ledgers and audit log; nightly stock reconciliation; restore drill before launch. |
| Tenant isolation | Tenant taken from the token or host only; warehouse, route and trip scopes inside a tenant (BR-055); never from the request body; application filter plus PostgreSQL row-level security; a cross-tenant test suite on every build; background jobs run one tenant at a time with tenant context (D13). |
| Security | OWASP ASVS Level 2; HTTPS only; `__Host-` cookies, CSRF double-submit token and Origin check (D12); refresh tokens bound to user, tenant and cell; per-tenant rate limits; OTP abuse limits and SMS cap priority (BR-050); mandatory TOTP for platform admins (D60). |
| Offline | Delivery PWA works offline for assigned trips: actions `CONFIRM`, `FAIL`, `RETURN` and `COLLECT` are queued and synced idempotently (D9, D59). Sales-rep order drafts autosave on the device, but submit needs a connection (D47). Other roles need a connection and show a clear offline state. |
| Accessibility | WCAG 2.2 AA for every web app; touch targets of at least 44 × 44 px on field-facing pages. |
| Localisation | English and Bangla UI, both shipping at launch for every app (D37); all text in message files; dates, numbers and money formatted by locale; tenant and warehouse time zones (UTC stored); layouts use CSS logical properties so right-to-left languages are possible later. |
| Currency and tax | BDT first; every amount carries an ISO 4217 code and is stored in minor units; each tenant has a default currency and each price list its own. Tax rates per category with `prices_include_tax` per tenant (D34). |
| Data residency | Provisional region AWS ap-south-1 (Mumbai), subject to a legal decision gate by the end of Sprint 4. The cell uses only portable components (D10). |
| Observability | Metrics, logs and traces tagged with tenant (top-50 label rule, D16) and request id; SLO burn-rate alerts. |
| Browser support | Recent Chrome on Android 8+ (portal and delivery); current Chrome, Edge and Firefox on desktop. |

---

## 8. Glossary

| Term | Meaning |
|---|---|
| **Tenant** | One distributor's private workspace, on its own subdomain. All business data belongs to exactly one tenant. States: `PROVISIONING`, `ACTIVE`, `SUSPENDED`, `CLOSED` (D60). |
| **Cell** | An independent deployment (API, database, storage, cache) serving a set of tenants. The MVP runs one cell. |
| **Control plane** | Platform-level services and data (tenants, platform admins) that sit outside any tenant workspace. |
| **Go-live date** | Tenant setting after which opening imports are no longer allowed (D36). |
| **Route / beat** | A fixed set of retailers visited on set weekdays, served from one warehouse (`routes`). |
| **Route assignment** | The link between a sales rep and a route (`route_assignments`). |
| **Trip** | A delivery run: one route, driver, vehicle note and date, with the orders loaded for it (`delivery_trips`). States: `PLANNED`, `DISPATCHED`, `RETURNED`, `CLOSED`, `CANCELLED`. |
| **Trip check-in** | The Warehouse manager's count of goods coming back on a `RETURNED` trip; it posts `DELIVERY_RETURN`, receives carried returns, records count differences and moves the trip to `CLOSED` (D24). |
| **Dispatch board** | The Warehouse manager's screen for building and dispatching trips. |
| **Retailer / retailer user** | A shop account of the distributor (`retailers`); a person who logs in for that shop by phone (`retailer_users`). |
| **Price list** | A set of prices per product and unit (`price_lists`, `price_list_items`). A retailer uses its own list, otherwise the tenant's single default list. |
| **Scheme / discount rule** | A trade promotion (`discount_rules`) of type `PERCENT`, `FLAT_PER_UNIT` or `BUY_X_GET_Y`. |
| **Free goods** | Units given under `BUY_X_GET_Y` (X, Y in base units), held as a separate order line with `is_free = true`, price 0 and `parent_line_id` to its paid line; reduced to available stock at submit (D48) and recalculated at delivery (D25, D58). |
| **Manual discount** | A percentage discount a staff member enters on a line, capped by tenant setting. |
| **Base unit / pack unit** | The smallest unit stock is counted in, and larger units with a conversion factor (case = 24 pieces). |
| **Order states** | `DRAFT`, `SUBMITTED`, `ON_HOLD`, `ACCEPTED`, `REJECTED`, `PICKING`, `PACKED`, `DISPATCHED`, `DELIVERED`, `PARTIALLY_DELIVERED`, `DELIVERY_FAILED`, `CANCELLED`. |
| **Hold reason** | Why an order is `ON_HOLD`: `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE` (D40). An order can have several (`holdReasons[]`, D57). Retailers see "Under review". |
| **`ORDER_APPROVER`** | Add-on role that grants `orders.approve`, typically to a senior sales rep (D53). |
| **Self-approval (`SELF_APPROVED`)** | Audit flag on a stock or receivable adjustment approved by its requester, allowed only when the Owner is the sole approver (D45). |
| **Return window** | Days after delivery during which a retailer may request a return in the portal (`return_window_days`, default 7, D50). |
| **Backorder** | Not supported in the MVP: a submit with insufficient stock is refused with `STOCK_INSUFFICIENT` (D21). |
| **Tax rate / tax category** | A rate per tenant and category code (`tax_rates`); each product has a tax category. `prices_include_tax` says whether prices already include it (D34). |
| **On hand / reserved / available** | Physical stock in the warehouse / stock promised to accepted orders / on hand minus reserved. |
| **Stock movement** | One append-only ledger record (`stock_movements`) of type `OPENING_BALANCE`, `RECEIPT`, `RESERVE`, `RELEASE`, `DISPATCH`, `DELIVERY_RETURN`, `CUSTOMER_RETURN`, `ADJUSTMENT_IN` or `ADJUSTMENT_OUT`. `RESERVE` and `RELEASE` change reserved only; `DISPATCH` reduces both on hand and reserved; the others change on hand. |
| **Delivery return** | Goods that left on a trip but were not delivered (shortage, refusal, failure or excess free units) and came back, posted at trip check-in (`DELIVERY_RETURN`). |
| **Customer return** | Goods returned by the retailer after delivery, posted when an approved return is `RECEIVED` (`CUSTOMER_RETURN`). Return states: `REQUESTED`, `APPROVED`, `REJECTED`, `RECEIVED`. Each line has `condition` `GOOD` or `DAMAGED`. |
| **Adjustment request** | A request to correct stock (`stock_adjustment_requests`: `PENDING`, `APPROVED`, `REJECTED`) that must be approved by someone other than the requester. |
| **Cycle count / stock count** | A count of selected products against system quantity (`stock_counts`: `DRAFT`, `SUBMITTED`, `CLOSED`; `stock_count_lines`); each variance becomes an adjustment request with reason `CYCLE_COUNT` (D30, D60). |
| **Pick task** | The warehouse work item to pick one accepted order (`pick_tasks`, `pick_task_lines`). States: `PENDING`, `IN_PROGRESS`, `COMPLETED`, `CANCELLED`. |
| **Delivery** | The outcome record for one order on a trip (`deliveries`): `PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED`. |
| **Delivery actions** | The driver's queued actions: `CONFIRM`, `FAIL`, `RETURN`, `COLLECT` (D59). |
| **Back at warehouse** | Driver action that moves a trip to `RETURNED`; blocked while actions are still queued (D44). |
| **Short pick** | Picking less than ordered; the difference is released and recorded as a discrepancy. |
| **Short delivery** | Delivering less than dispatched because of a shortage or refusal. |
| **Discrepancy** | A recorded exception (short pick, short or failed delivery, check-in count difference, adjustment, return, `REJECTED_RETURN`, sync conflict) to be reviewed and resolved (`discrepancies`: `OPEN`, `RESOLVED`). |
| **Receivable entry** | One append-only record in a retailer's ledger (`receivable_entries`): `OPENING_BALANCE`, `INVOICE`, `PAYMENT`, `CREDIT_NOTE` or `ADJUSTMENT`. |
| **Retailer balance** | The running amount a retailer owes (`retailer_balances`); payments are not matched to invoices in the MVP (D33). |
| **Delivery invoice** | The numbered `INVOICE` entry posted at delivery for the delivered value. It is not a statutory tax invoice. |
| **Credit note** | A `CREDIT_NOTE` entry posted when an approved return is `RECEIVED` (D42). |
| **Payment reference** | A retailer-submitted payment claim, which moves from `PENDING_VERIFICATION` to `VERIFIED` or `REJECTED`. |
| **Receivable adjustment request** | An Accountant's request to correct a balance (`receivable_adjustment_requests`: `PENDING`, `APPROVED`, `REJECTED`); approval posts the `ADJUSTMENT` entry (D54). |
| **Field collection** | Cash or cheque collected by a driver or sales rep (`payments` with `method`, `collected_by`), `PENDING_VERIFICATION` until the Accountant confirms the handover (D32). |
| **Import job / export job** | Background CSV import (`import_jobs`: `QUEUED`, `VALIDATING`, `FAILED`, `COMPLETED`, `CANCELLED`) or export (`export_jobs`: `QUEUED`, `RUNNING`, `FAILED`, `COMPLETED`, `EXPIRED`; files kept 7 days) (D55). |
| **Warehouse assignment** | Link between a warehouse user and the warehouses they may work in (`user_warehouses`, D60). |
| **Credit limit / headroom** | The maximum exposure allowed for a retailer / the limit minus balance minus open orders. |
| **Idempotency key** | A client-generated key that makes a retried request take effect only once. |
| **Outbox** | A table (`outbox_events`) used to publish events and notifications reliably after a transaction commits. |
| **PWA** | Progressive web app: a website that can be installed and can work offline, with no app store. |
| **OTP** | A one-time password: a 6-digit code sent by SMS for retailer and phone-login staff login (`otp_challenges`: `ACTIVE`, `VERIFIED`, `EXPIRED`, `LOCKED`). |

---

## 9. Assumptions, dependencies and open questions

### 9.1 Assumptions

- A-1. Distributors will enter goods receipts in the system; supplier or principal integration is not needed for the MVP.
- A-2. Each order is fulfilled from one warehouse (the retailer's route warehouse unless staff override it, D38). Multiple warehouses are supported in the data, but most pilot tenants run one.
- A-3. Sales reps and drivers have Android phones with Chrome and at least intermittent data. Warehouses have Wi-Fi or reliable data.
- A-4. Retailers have a working mobile number that can receive SMS. Portal use is optional, because reps can still take every order.
- A-5. Pilot tenants accept delivery invoices that are not statutory tax invoices during the pilot.
- A-6. Team and timeline follow D1: 4 engineers, 10 sprints plus a 4-week buffer, launch committed by the end of week 24, pilot in weeks 21–28.

### 9.2 Dependencies

| ID | Dependency | Owner | Needed by |
|---|---|---|---|
| DEP-1 | Contract with a local Bangladesh SMS gateway (primary) and an international fallback provider, plus sender ID registration | Product Owner | Sprint 1 (OTP build); live by Sprint 7 |
| DEP-2 | Legal opinion on Bangladesh data-protection and residency requirements (D10 decision gate) | Product Owner | End of Sprint 4 |
| DEP-3 | Signed design-partner distributor, with sprint demos and consent to use their data for test data (D19) | Product Owner | Before Sprint 1 |
| DEP-4 | Bangla translations of all UI text (Bangla ships at launch, D37), reviewed by a native speaker from the design partner | Product designer / Product Owner | Sprint 7 |
| DEP-5 | Transactional email provider for staff email | Platform engineer | Sprint 1 |
| DEP-6 | Cost model reviewed monthly (D15), including the SMS cost per tenant | Engineering lead | Ongoing |

### 9.3 Open questions

| ID | Question | Proposed default until decided | Decide by |
|---|---|---|---|
| Q-14 | Does the delivery invoice need a printable or shareable format (PDF) at the shop? | On-screen in portal and staff app; PDF later | Sprint 5 |
| Q-15 | What is the retention period for audit log and OTP records, per jurisdiction? | Audit log 7 years; OTP challenges 30 days | Sprint 4 (with legal opinion) |

### 9.4 Resolved questions

| ID | Question | Resolution |
|---|---|---|
| Q-1 | Definition of "possible duplicate" | Resolved — D23 (BR-006) |
| Q-2 | Insufficient stock on submit | Resolved — D21 (BR-005) |
| Q-3 | SMS to retailers | Resolved — D31 (BR-053, NTF-005) |
| Q-4 | Field cash collection | Resolved — D32 (BR-033, RCV-008) |
| Q-5 | Free goods after shortages | Resolved — D25 (BR-013) |
| Q-6 | Damaged returns | Resolved — D26 (BR-036) |
| Q-7 | When `DELIVERY_RETURN` posts | Resolved — D24 (BR-028, DLV-009) |
| Q-8 | Tax-inclusive prices and line tax fields | Resolved — D34 (BR-016, CAT-006) |
| Q-9 | Self-approval of `ON_HOLD` orders | Resolved — D35 (BR-024) |
| Q-10 | Open item versus running balance | Resolved — D33 (BR-039) |
| Q-11 | Cycle counts | Resolved — D30 (INV-007, RPT-006) |
| Q-13 | Owner approving their own opening import after go-live | Resolved — D36: opening imports after go-live are not allowed (BR-040) |
| Q-12 | May Sales reps create retailers in the field? | Resolved — API design permission map (D52): `retailers.manage` scoped to their routes; credit limit and price list stay with Owner and Accountant (`retailers.credit.manage`) (RTE-003, RTE-006) |
| Q-16 | Who marks over-the-counter returns `RECEIVED` | Resolved — D39: Warehouse manager |
| Q-17 | Codes for credit and discount-cap holds | Resolved — D40: `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`; multiple per order (D57) |
| Q-16 | Who marks an over-the-counter return `RECEIVED` | Resolved — D39 (Warehouse manager) |
| Q-17 | Hold reason codes | Resolved — D40 (`CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`) |
| — | Dispatch SMS default | Resolved — D41 (off) |
