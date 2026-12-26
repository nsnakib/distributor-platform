| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Product Designer |
| **Version** | 1.1 |
| **Last updated** | 2026-12-15 |

# UX Screen Inventory and User Flows

**Change log.** 1.0 (2026-12-15): first approved version (D1–D38). 1.1 (2026-12-15): Addendum B (D39–D52) and Addendum C (D53–D60) applied: staff phone OTP login, sales-rep draft autosave, `FREE_GOODS_REDUCED`, best-value discount rule, multiple hold reasons, approve-and-receive at check-in, `REJECTED_RETURN`, `COLLECT` in the offline queue, warehouse scoping, stock count states, receivable adjustment requests, exports, SMS cap priority; error codes and permission names now taken from the API design (D52).

Screens, navigation, user flows, offline behaviour, design-system components, content rules and UX budgets for the two MVP web apps:

- **`distributor-web`**: the staff app. Desktop first; tablet for picking; phone for delivery (the delivery PWA, D9) and for sales reps in the field.
- **`retailer-portal`**: the retailer app. Mobile first, for shop owners on low-end Android phones with patchy connectivity. Login by phone number and SMS one-time code (D2).

**Source of truth.** [`docs/reviews/2026-12-15-cto-review-resolution.md`](../reviews/2026-12-15-cto-review-resolution.md) (decisions D1–D20, Addendum A D21–D38, Addendum B D39–D52 and Addendum C D53–D60, the canonical order state machine, the canonical entity states in D28 and the canonical roles) wins over everything else. Where the older Frontend Todo Plan, Engineering Standards or Project Plan disagree with it, this document follows the decisions file. Examples: sprint numbering is now Sprint 0–9, and the portal JS budget is 170 KB, not 200 KB. **Error codes and permission names** are not defined here: [`docs/architecture/api-design.md`](../architecture/api-design.md) is the catalogue of record (§4.3 permissions, §8 error and warning codes, D52). Every code and permission named in this document is copied from it; a new one is added there first.

**Role abbreviations used in tables**

| Code | Canonical role | App |
|---|---|---|
| OWN | Owner/Admin | distributor-web |
| SR | Sales representative | distributor-web |
| WS | Warehouse staff | distributor-web |
| WM | Warehouse manager | distributor-web |
| DS | Delivery staff | distributor-web (delivery PWA routes) |
| ACC | Accountant | distributor-web |
| RU | Retailer user | retailer-portal |
| AP | Order approver (add-on role `ORDER_APPROVER`, D53) | distributor-web; given to a Sales representative so they can approve `ON_HOLD` orders (`orders.approve`) |
| — | Platform admin | Control plane only (`console.example.com`, email + password + mandatory TOTP, D60); no screens in these two apps |

API role codes: OWN = `OWNER`, SR = `SALES_REP`, WS = `WAREHOUSE_STAFF`, WM = `WAREHOUSE_MANAGER`, DS = `DELIVERY_STAFF`, ACC = `ACCOUNTANT`, AP = `ORDER_APPROVER`, RU = `RETAILER_USER`. Warehouse staff and Warehouse managers see only their assigned warehouses (`user_warehouses`, D60); Owners see all.

**Device codes:** D = desktop/laptop, T = tablet, P = phone. "P > D" means design for the phone first, then make sure it works on desktop.

---

## 1. UX principles

1. **Operational speed over decoration.** Every screen exists to move an order, a unit of stock or a payment forward. Dense, scannable tables on desktop. The primary action is always visible: a sticky footer on phone and tablet, top right on desktop. No hero images, no decorative motion, no carousels. Success means fewer taps, not a nicer look.
2. **Minimal typing.** Prefer search-and-pick, steppers, barcode scans, defaults and "same as last time" (reorder, last used warehouse, today's route). Free text appears only for reasons and notes, and reasons start with a pick list of common reasons; "Other" opens a text field.
3. **Large touch targets where hands are busy.** Warehouse and delivery screens use touch targets of at least 48×48 CSS px, 16 px minimum body text (18 px for quantities), high-contrast mode by default, and one-handed bottom actions. Desktop staff screens keep the WCAG 2.2 minimum of 24×24 px.
4. **Offline-tolerant.** The delivery PWA is fully offline-capable for its own actions (D9, D59). Sales-rep order drafts autosave to the device (IndexedDB) and survive lost connectivity; submitting needs a connection (D47). Every other screen must *never lose input*: forms keep their state locally until saved, creates send an `Idempotency-Key` and retry safely, and the UI states clearly when a connection is required. Full offline for other roles is out of scope (D9).
5. **Bilingual English/Bangla from day one.** English **and** Bangla both ship at launch, in both apps (D37). Every string comes from a message file; none is hard-coded. Layouts are tested with Bangla strings, which run roughly 30% longer and use taller glyphs. Users can switch language on every login screen and in their profile.
6. **RTL-ready.** Use CSS logical properties only (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Directional icons (back, next, stepper chevrons) flip by `dir`. Lint blocks physical `left`/`right` properties.
7. **Accessible: WCAG 2.2 AA.** Keyboard operable, visible focus (2.4.11 Focus Not Obscured: sticky footers must not hide the focused field), target size (2.5.8), no drag-only interaction (2.5.7: the dispatch board also offers "Move to trip…" menus), status never shown by colour alone, and accessible authentication (3.3.8: OTP fields allow paste and SMS autofill).
8. **Permission-aware UI.** Navigation, buttons and fields show only what the user's role and permissions allow. The API still decides (Engineering Standards §6). Separation of duties is visible: the user who requested an approval never sees an enabled Approve button for it, and a tooltip explains why. The single exception is a sole Owner (D45): the Owner may approve their own stock or receivable adjustment with an explicit "Approve own request" action, flagged `SELF_APPROVED` in the audit log and listed in the weekly owner report. Held orders: the creator never approves unless they are an Owner (D35).
9. **State is explicit.** Order, trip, payment, return and adjustment states use the exact canonical names in data and the same badge everywhere, with translated labels. Every transition shows who did it, when and why (timeline).
10. **Exceptions first.** Lists default to what needs action: `ON_HOLD` orders, short picks, `DELIVERY_FAILED`, payments `PENDING_VERIFICATION`, open discrepancies.

---

## 2. Device and context matrix

| Role | Primary device | Secondary | Environment | Connectivity | Primary tasks | Design implications |
|---|---|---|---|---|---|---|
| Owner/Admin | Desktop/laptop in office | Phone (glance at dashboard, approve holds) | Office, sometimes on the move | Broadband; mobile data when away | Onboarding, dashboard, approve `ON_HOLD`, approve receivable adjustments, users & roles, settings | Dense tables; review queue and dashboard must work on a phone |
| Sales representative | Phone (route visits) | Desktop (follow-up) | In shops, standing, one hand, sunlight | Patchy 3G/4G | Today's route, capture orders, check price/stock, record cash or cheque collections (D32), record returns (D27), follow up | Order pages are phone-first with the portal's mobile budgets (D47); drafts autosave to IndexedDB; clear "connection needed to submit" |
| Warehouse staff | Tablet (10", mounted or handheld) | Shared desktop for receipts | Warehouse floor, gloves, noise, poor light | Warehouse Wi-Fi with dead spots | Pick, verify, pack, receive stock, cycle count (D30), request adjustment | 48 px+ targets, barcode input, high contrast, auto-retry on reconnect; often signs in by phone OTP (D46); sees assigned warehouses only (D60) |
| Warehouse manager | Desktop | Tablet on the floor | Warehouse office and floor | Wi-Fi | Assign pick tasks, dispatch board by trip, approve stock adjustments, trip check-in (count returned goods, D24), approve and receive returns (D27), reschedule failed deliveries, resolve discrepancies | Board view on desktop; queue views work on tablet |
| Delivery staff | Phone (often low-end Android) | — | Vehicle and shop fronts, outdoors, time pressure | Frequently offline | My trip, stop list, confirm / short / fail / return, record cash or cheque collection (D32), sync | Offline PWA (D9), 150 KB JS budget, one-handed, works in sunlight; usually signs in by phone OTP, no email needed (D46) |
| Accountant | Desktop | — | Office | Broadband | Retailer balances and statements, record payments, verify retailer payment references and field collections (D32), adjustments, tax rates (read) | Keyboard-first entry, exact money display, export |
| Retailer user | Low-end Android phone (often 2–3 GB RAM, small screen 360×640) | — | In own shop, interrupted often | Patchy 3G/4G, prepaid data | Reorder, browse catalogue, track orders, see balance, submit payment reference, request return | 170 KB JS, few images, text-first catalogue, OTP login, Bangla default if the tenant locale is `bn` |

---

## 3. Information architecture

### 3.1 distributor-web navigation map

```mermaid
flowchart LR
    LOGIN[Login: email or phone OTP / Invitation / Reset] --> HOME{Role home}
    HOME --> DASH[Dashboard]
    HOME --> ORD[Orders]
    ORD --> ORD1[All orders]
    ORD --> ORD2[Review queue ON_HOLD]
    ORD --> ORD3[New order]
    ORD --> ORD4[My routes today]
    HOME --> INV[Inventory]
    INV --> INV1[Stock overview]
    INV --> INV2[Goods receipts]
    INV --> INV3[Adjustments]
    INV --> INV4[Cycle counts]
    HOME --> WH[Warehouse]
    WH --> WH1[My pick tasks]
    WH --> WH2[Task assignment]
    WH --> WH3[Dispatch board by trip]
    WH --> WH4[Trip check-in]
    WH --> WH5[Failed deliveries]
    HOME --> DLV[Delivery PWA /delivery]
    DLV --> DLV1[My trip]
    DLV1 --> DLV2[Stops]
    DLV --> DLV3[Sync status]
    DLV --> DLV4[Collections]
    ORD --> ORD5[Record collection]
    HOME --> RET[Returns]
    HOME --> AR[Receivables]
    AR --> AR1[Retailer balances]
    AR --> AR2[Payments and verification]
    AR --> AR3[Adjustments]
    HOME --> MD[Master data]
    MD --> MD1[Products and categories]
    MD --> MD2[Retailers]
    MD --> MD3[Routes]
    MD --> MD4[Price lists and discount rules]
    MD --> MD5[Warehouses]
    MD --> MD6[Imports]
    HOME --> CTRL[Control]
    CTRL --> CTRL1[Discrepancies]
    CTRL --> CTRL2[Audit log]
    HOME --> SET[Settings]
    SET --> SET1[Business and ordering rules]
    SET --> SET2[Users and roles]
    SET --> SET3[Retailer portal]
    SET --> SET5[Tax rates]
    SET --> SET4[Setup wizard until go-live]
    HOME --> NOTIF[Notifications bell]
    HOME --> ACCT[My account]
    HOME --> EXP[My exports]
```

**Shell.** Desktop: a collapsible side navigation (inline-start) with the top bar holding tenant name, global search (order number, retailer, SKU, barcode), notifications bell and account menu. Tablet: the side navigation collapses to icons. Phone: a bottom tab bar with the role's four most-used destinations plus "More".

**Role home (landing after login).** Owner → Dashboard (Setup wizard until go-live). Sales rep with `ORDER_APPROVER` → My routes today, with a review-queue badge. Sales rep → My routes today. Warehouse staff → My pick tasks. Warehouse manager → Dispatch board. Delivery staff → `/delivery` (My trip). Accountant → Payments to verify.

### 3.2 Navigation visibility by role

| Navigation item | OWN | SR | WS | WM | DS | ACC |
|---|---|---|---|---|---|---|
| Dashboard (`dashboard.read`) | ✓ (full) | — (home is My routes) | — | assigned warehouses | — | ✓ |
| Orders: all orders | ✓ | own routes' retailers | read | ✓ | own trips | read |
| Orders: review queue (`orders.approve`) | ✓ | only with add-on role `ORDER_APPROVER`; never own orders (D35) | — | — | — | — |
| Orders: new order | ✓ | ✓ | — | — | — | — |
| My routes today | — | ✓ | — | — | — | — |
| Inventory: stock overview, ledger | ✓ | read | assigned warehouses | assigned warehouses | — | read |
| Goods receipts | read | — | ✓ | ✓ | — | read |
| Stock adjustments | request + approve | — | request | request + approve | — | read |
| Cycle counts | ✓ | — | ✓ | ✓ | — | read |
| Record collection (`payments.collect`) | — | ✓ | — | — | ✓ (in PWA) | — |
| My pick tasks | — | — | ✓ | ✓ | — | — |
| Task assignment, dispatch board, trip check-in, failed deliveries | ✓ | — | read trips | ✓ | — | — |
| Delivery PWA | — | — | — | fallback (`deliveries.perform`) | ✓ | — |
| Returns | ✓ approve | record for own retailers | read | ✓ approve + receive | record (in PWA, D29) | read |
| Receivables | ✓ (approve adjustments) | balances of own retailers (read) | — | — | — | ✓ |
| Master data | ✓ | retailers on own routes (create, edit) | read products | warehouses (catalogue read-only) | — | retailers (credit limit, price list), price lists read |
| Imports (opening imports only until go-live, D36) | ✓ all types | — | — | opening stock | — | opening balances |
| Exports (orders, stock balances, receivables; per read permission) | ✓ | orders, receivables of own retailers | orders, stock | orders, stock | — | ✓ |
| Discrepancies | ✓ resolve | — | read | ✓ resolve | — | read |
| Audit log (`audit.read`) | ✓ | — | — | ✓ | — | ✓ |
| Settings, users & roles | ✓ | — | — | users (read) | — | tax rates (read) |
| Notifications, My account | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Hidden items are removed, not greyed out. A direct URL the user may not open shows the permission-denied state (DW-SYS-02), never a blank page.

### 3.3 retailer-portal navigation map

```mermaid
flowchart LR
    P1[Phone number] --> P2[Enter OTP]
    P2 --> H[Home]
    H --> C[Catalogue]
    C --> PD[Product]
    PD --> CART[Cart]
    C --> CART
    CART --> CO[Checkout]
    CO --> OK[Order placed]
    OK --> OT[Order tracking]
    H --> OH[My orders]
    OH --> OT
    OT --> RR[Request return]
    H --> BAL[Balance and statement]
    BAL --> PAY[Submit payment reference]
    H --> PROF[Profile and language]
```

**Shell.** A bottom tab bar with 4 items (Home, Catalogue, Orders, Account) and the cart as a floating button showing an item count. Balance sits under Account, or on Home when the tenant enables balance display. A top bar shows the distributor's name and logo (tenant branding) and an offline banner when needed. The portal is served on the tenant's own host (`{tenant}.shop.example.com`), so a retailer who buys from two distributors uses two separate portals and two separate retailer users (a retailer user belongs to exactly one retailer, D60). Retailers first arrive through the link in their invitation SMS; the login screen shows the address for bookmarking (D50).

---

## 4. Screen inventory

Every screen has loading (skeleton), empty, error (with retry) and permission-denied states (Engineering Standards §6). The "States" column lists only states that need specific design.

### 4.1 System and authentication: distributor-web

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-SYS-01 | App shell | `/*` | all staff | D, T, P | Layout, navigation, global search, toasts, error boundary | Side nav / bottom tabs, tenant name, bell, account menu | Navigate, search | Global offline banner (non-delivery routes): "You're offline. Changes can't be saved until you reconnect." | 0 |
| DW-SYS-02 | Not found / permission denied | `/404`, inline | all | all | Explain what happened and how to get back | Illustration-free message, "Go to my home" | Go home, request access (mailto Owner) | Separate copy for 403 and 404; cross-tenant ids show 404 | 0 |
| DW-SYS-03 | Health / version | `/health` | internal | D | Show build and API version | Result of `/api/v1/meta/version` | — | API unreachable | 0 |
| DW-SYS-04 | My exports | `/exports` | any staff with the data's read permission | D | Download CSV exports (D55) | Export jobs: type (`orders`, `stock-balances`, `receivables`), filters used, state `QUEUED` / `RUNNING` / `COMPLETED` / `FAILED` / `EXPIRED`, created, expires | Download (short-lived link), re-run | Files are deleted after 7 days (`EXPORT_EXPIRED` → "This file has expired. Run the export again"); notification when ready | 7 |
| DW-AUTH-01 | Staff login | `/login` | all staff | D, P | Sign in with the user's login method (D46) | Two tabs: **Email** (email, password show/hide) and **Phone** (phone number → DW-AUTH-07); last-used tab remembered on the device; language switch; tenant host shown for bookmarking | Sign in, forgot password (email users only) | `AUTH_INVALID_CREDENTIALS` is the same message for unknown user and wrong login method (no hint); `AUTH_ACCOUNT_LOCKED` → countdown from `Retry-After`; `TENANT_MISMATCH` → "This account belongs to another workspace"; `TENANT_SUSPENDED` → full-page notice | 1 |
| DW-AUTH-02 | Forgot password | `/forgot-password` | staff with `EMAIL_PASSWORD` login | D, P | Request reset email | Email field | Send link | Always the same confirmation text (no account enumeration); does not apply to `PHONE_OTP` users (copy: "Signed in with your phone? Just request a new code") | 1 |
| DW-AUTH-03 | Reset password | `/reset-password#token=` | staff with `EMAIL_PASSWORD` login | D, P | Set a new password | New password (minimum 10 characters, breached-password check), confirm | Save | `PASSWORD_RESET_TOKEN_INVALID` → request a new link; `PASSWORD_POLICY_VIOLATION` inline | 1 |
| DW-AUTH-04 | Accept invitation | `/invite#token=` | invited staff | D, P | Create account from an email or SMS invitation (D46) | Shows tenant, inviter and role(s); name, language; password only for `EMAIL_PASSWORD` invitations; `PHONE_OTP` invitations go on to a first OTP login (DW-AUTH-07) | Accept | `INVITATION_EXPIRED` → "Ask your Owner to resend"; `INVITATION_INVALID` → same with link to login | 1 |
| DW-AUTH-05 | Session expired dialog | modal | all staff | all | Re-authenticate without losing form state | Password field (email prefilled), or phone OTP for `PHONE_OTP` users | Sign in again | Shown after a failed silent refresh (`AUTH_REFRESH_INVALID`, `AUTH_REFRESH_REUSED`); the delivery PWA queue keeps working offline and syncs after re-login | 1 |
| DW-AUTH-06 | My account | `/account` | all staff | D, P | Profile, language, password, sessions | Name, login method (read-only), language (English / বাংলা), change password (email users) | Save, log out, log out everywhere (confirm) | — | 1 |
| DW-AUTH-07 | Staff phone login (OTP) | `/login/phone`, `/login/phone/verify` | staff with `PHONE_OTP` login (typically DS, WS; D46) | P, T | Sign in without email | Same components and limits as RP-AUTH-01/02: phone with country preset, single `one-time-code` input, 5-min countdown, resend after 60 s | Send code, verify | Always "If this number is registered you'll get a code" (request always returns 202); `OTP_INVALID` with attempts left, `OTP_EXPIRED`, `OTP_TOO_MANY_ATTEMPTS`, `OTP_DAILY_CAP_REACHED` → "Ask your manager" | 1 |

### 4.2 Tenant onboarding wizard

Shown to the Owner after first login until go-live. The wizard is a stepper. Each step can be left and resumed, and step completion is computed from data, not stored as clicks.

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-ONB-01 | Setup overview | `/setup` | OWN | D | Checklist to go-live with progress | Stepper: Business → Warehouses → Imports → Team → Go-live; completion per step | Continue, skip optional step | Shows "Opening imports close at go-live on {go-live date}"; after go-live they are not allowed at all (D36) | 2 |
| DW-ONB-02 | Business settings | `/setup/business` | OWN | D | Legal name, logo, currency, time zone, default locale, planned go-live date | Form; currency/time zone pickers (no hard-coded defaults; country preset suggests values) | Save | Currency locked after first order (warn) | 2 |
| DW-ONB-03 | Ordering and tax rules | `/setup/rules` | OWN | D | Manual discount cap (default 5%), credit check default, tax rates and `prices_include_tax` (D34) | Number inputs with explanation; "Prices include tax" toggle (default on) with a worked example; tax rates table (category code, rate), same as DW-SET-08 | Save | Duplicate detection is fixed at 10 minutes (D23) and shown as read-only info, not a setting | 2 |
| DW-ONB-04 | Warehouses | `/setup/warehouses` | OWN | D | Create at least one warehouse | Inline list + add form | Add, edit | Empty: "Add your main warehouse" | 2 |
| DW-ONB-05 | Data imports | `/setup/imports` | OWN | D | Guided CSV imports in dependency order: categories → products → routes → retailers → price lists → opening stock → opening balances | Import cards with template download, status chip (Not started, then the `import_jobs` states `QUEUED` / `VALIDATING` / `FAILED` / `COMPLETED` / `CANCELLED`, D55), row counts | Download template, upload, cancel while `QUEUED`/`VALIDATING`, view errors | All-or-nothing: on failure "No rows were imported; fix the 12 errors and upload again"; `OPENING_IMPORT_ALREADY_APPLIED` explains which warehouse/product or retailer already has an opening balance | 2 |
| DW-ONB-06 | Invite team | `/setup/team` | OWN | D | Invite staff with roles and login method (D46) | Repeating rows: name, login method (`EMAIL_PASSWORD` / `PHONE_OTP`; phone suggested for Delivery staff and Warehouse staff), email or phone, role(s) incl. add-on `ORDER_APPROVER`, assigned warehouses (D60) | Send invitations (email link or SMS link) | `CONFLICT_DUPLICATE` on email/phone; `PLAN_LIMIT_REACHED` → plan message | 2 |
| DW-ONB-07 | Go-live review | `/setup/go-live` | OWN | D | Verify and confirm go-live | Summary counts (products, retailers, routes, opening stock value, opening balances total), checklist warnings | Confirm go-live (typed confirmation) | Confirmation text states that opening stock and opening balances can no longer be imported afterwards; corrections then use stock and receivable adjustments (D36). The wizard becomes read-only | 2 |

### 4.3 Master data

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-MD-01 | Warehouses | `/master/warehouses` | OWN, WM | D | Manage warehouses | Table: code, name, address, active | Add, edit, archive | Archive blocked while stock > 0 (show reason) | 2 |
| DW-MD-02 | Categories | `/master/categories` | OWN | D | Two-level category tree (D7) | Tree list, product counts | Add, rename, move, archive | Max depth 2 enforced in UI (`CATEGORY_DEPTH_EXCEEDED`); `CATEGORY_IN_USE` on archive | 2 |
| DW-MD-03 | Products | `/master/products` | OWN; read: all other staff | D | Find and manage products | DataTable: SKU, name, category, barcode, base unit, tax category, active; filters | New, import (OWN), archive | Empty → "Import products" CTA | 2 |
| DW-MD-04 | Product detail / edit | `/master/products/:id` | OWN (others read-only) | D | Product with units and barcode | Form: SKU, names (EN/BN), category, barcode (scan into field), base unit, units table (unit, factor, e.g. case = 24 pcs), tax category (from `tax_rates`, D34) | Save, add unit, archive | `VERSION_CONFLICT` → "Reload latest"; `CONFLICT_DUPLICATE` on SKU/barcode field; `UNIT_IN_USE` locks the factor of a used unit | 2 |
| DW-MD-05 | Routes | `/master/routes` | OWN; read: SR, WM | D | Routes (beats) | Table: code, name, warehouse, visit weekdays (chips), retailers, assigned reps | New, import, edit | — | 2 |
| DW-MD-06 | Route detail | `/master/routes/:id` | OWN | D | Retailers on route, rep assignments (D5) | Weekday picker, warehouse, retailer list (visit order), sales rep assignment | Assign/unassign rep, add/move retailers | Moving a retailer shows its old → new route | 2 |
| DW-MD-07 | Retailers | `/master/retailers` | OWN; SR (own routes: create, edit); read WM, ACC; DS (own trips) | D, P | Retailer list | DataTable: code, shop name, owner, phone, route, price list, credit limit, balance (Sprint 7) | New (OWN, SR), import (OWN) | SR sees only retailers on assigned routes | 2 |
| DW-MD-08 | Retailer detail | `/master/retailers/:id` | OWN, SR (own routes); credit limit and price list: OWN, ACC; read WM, ACC | D, P | Retailer profile hub | Tabs: Profile, Portal users (phones E.164; each user belongs to exactly this retailer, D60), Orders, Statement (S7), Returns; credit limit; price list | Edit, add portal user (sends the invitation SMS with the portal link, D50), deactivate portal user | `CONFLICT_DUPLICATE` (`phone`) when the number is already a portal user | 2 |
| DW-MD-09 | Price lists | `/master/price-lists` | OWN; read SR, ACC | D | Default and retailer-specific lists | Table: name, default flag, retailers count, valid from | New, duplicate, import | Exactly one default per tenant (enforced, D38) | 2 |
| DW-MD-10 | Price list editor | `/master/price-lists/:id` | OWN | D | Edit prices per product and unit | Virtualised editable grid: product, unit, price, valid from; bulk % change | Save changes (batch), import | Unsaved-changes guard; 412 conflict | 2 |
| DW-MD-11 | Discount rules | `/master/discount-rules` | OWN | D | Rules for schemes (D3) | Table: name, type (`PERCENT`, `FLAT_PER_UNIT`, `BUY_X_GET_Y`), target (product/category), scope (price list / all retailers), validity, priority, active | New, deactivate | Badge "Expired" / "Scheduled" | 2 |
| DW-MD-12 | Discount rule editor | `/master/discount-rules/:id` | OWN | D | Define one rule | Type-driven form; `BUY_X_GET_Y`: "Buy [X] get [Y] free of the same product", with X and Y entered in base units and a helper showing them in cases (D58); live preview sentence; overlap warning listing rules that also match | Save | Helper: "When several rules match a line, the one giving the largest discount wins; priority breaks ties. No stacking" (D49); `DISCOUNT_RULE_INVALID` mapped to fields | 2 |
| DW-MD-13 | Imports hub | `/master/imports` | OWN (all types); WM (opening stock); ACC (opening balances) | D | All CSV imports and history (D6) | Import types allowed for the user (`IMPORT_TYPE_NOT_ALLOWED` otherwise), job history table (type, file, rows, status, actor, time) | New import, download template, cancel, download error report | After go-live the opening stock and opening balance cards are removed and replaced by links to stock adjustments and receivable adjustments (D36) | 2 |
| DW-MD-14 | Import job detail | `/master/imports/:jobId` | as DW-MD-13 | D | Progress and result | Status (`QUEUED` → `VALIDATING` → `COMPLETED`, `FAILED` or `CANCELLED`), progress bar (polled), row counts, error table (row, column, message), error CSV | Download errors, cancel (`QUEUED`/`VALIDATING` only), re-upload | Long job: safe to leave the page; notification on completion | 2 |

### 4.4 Orders

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-ORD-01 | Order list | `/orders` | OWN, SR (own routes), WS, WM, ACC; DS (own trips) | D, P | Find and track orders | Status tabs (All, `ON_HOLD`, `ACCEPTED`, in warehouse, `DISPATCHED`, exceptions), filters (retailer, route, warehouse, rep, date, source `STAFF`/`PORTAL`, hold reason), saved views; columns: number, retailer, route, total, status badge, hold-reason chips, source, created | Open, new order, export (export job, DW-SYS-04) | Filters in URL; empty per tab ("No orders on hold") | 3 |
| DW-ORD-02 | Order detail | `/orders/:id` | as list | D, P | Everything about one order | Header (number, status badge, retailer, route, warehouse, hold banner listing **every** hold reason: `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`, D57), lines (qty in unit + base, price, rule discount, manual discount, tax), each free line nested under its paid line (D58), totals, status timeline (`order_status_history`: actor, time, reason), linked pick task / trip / delivery / returns / delivery invoice | Actions come from the API's `allowedActions`: Edit (`DRAFT`/`SUBMITTED`/`ON_HOLD`), Approve/Reject (`ON_HOLD`), Cancel (per state table), Reschedule (`DELIVERY_FAILED`) | Not-allowed actions hidden; `ORDER_INVALID_TRANSITION` → refresh with toast "Order moved to PICKING by Rahim at 10:42"; `ORDER_DELIVERY_RETURN_PENDING` → "Reschedule after the trip is checked in" | 3 |
| DW-ORD-03 | Create / edit order | `/orders/new`, `/orders/:id/edit` | SR, OWN | P > D (portal mobile budgets, D47) | Capture an order fast | Retailer picker (route-first, recent), warehouse (defaults to the retailer's route warehouse; staff may override, D38), credit panel (limit, balance, open orders = `ACCEPTED` + `PICKING` + `PACKED` + `DISPATCHED` not yet invoiced (D22), available credit), product search (name/SKU/barcode), unit selector, qty stepper, live price, applied rule (largest discount value wins, D49), free-goods line nested under its paid line (D58), manual discount % with cap meter (cap applies to the manual discount only, after the rule discount, D60), stock hint (available = on_hand − reserved), totals bar with tax shown per `prices_include_tax` (D34); draft status chip ("Saved on this phone 10:42") | Save draft, submit, reduce to available | Draft autosaves to IndexedDB on every change and survives lost connectivity and reloads (D47); Submit needs a connection (disabled with reason offline). `STOCK_INSUFFICIENT` (paid lines only, D21): order stays `DRAFT`, short lines show `availableBase`, **Reduce to available** drops 0-available lines after confirmation and resubmits. `FREE_GOODS_REDUCED` warning (D48): amber line note "Free items reduced to 2 (only 2 in stock)", order still submitted. Manual discount above cap → amber "This order will go ON_HOLD for approval"; same for credit; double-submit protected by the draft's Idempotency-Key | 3 |
| DW-ORD-04 | Review queue | `/orders/review` | OWN; SR with add-on role `ORDER_APPROVER` (D53) | D, P | Work `ON_HOLD` orders | Queue cards/table with one chip per hold reason (an order can have several, D57): `CREDIT_LIMIT` (balance + open orders + this vs limit), `DISCOUNT_CAP` (manual discount given vs cap), `POSSIBLE_DUPLICATE` (side-by-side comparison with the earlier order: same retailer, same products and quantities, within 10 minutes, any channel, D23); filter by hold reason | Approve (optional note), reject (reason required), open; when `POSSIBLE_DUPLICATE` is the only reason, "Reject as duplicate" is the primary action | Creator cannot approve their own held order unless they are an Owner (D35): Approve is hidden on own orders, tooltip "Another approver is needed" (`ORDER_SELF_APPROVAL` if forced); approving may fail with `STOCK_INSUFFICIENT` → stays on hold with the short lines listed | 3 |
| DW-ORD-05 | Reject / cancel dialog | modal | per state table | all | Capture reason | Reason pick list + note; consequence text ("Reserved stock will be released") | Confirm | Destructive styling | 3 |
| DW-ORD-06 | My routes today | `/orders/my-routes` | SR | P | Route visit worklist | Today's route(s) by weekday, retailer list in visit order: last order date, balance, open orders; visited/ordered markers | Start order for retailer, reorder last, record collection, record return, call (tel:) | No route today → show all assigned routes | 3 |
| DW-ORD-07 | Record collection (sales rep) | `/collections/new?retailer=` | SR (`payments.collect`, own routes) | P | Record cash or cheque received in the field (D32) | Retailer (prefilled from route visit), method `CASH` / `CHEQUE`, amount, cheque number (reference) for cheques, collected at; current balance shown | Save (Idempotency-Key) → payment `PENDING_VERIFICATION`, source `FIELD`, `collectedBy` = me | Copy: "Balance changes after the Accountant confirms the handover"; offline → form kept on the device, Save needs a connection (sales reps are not offline-capable, D47); `PAYMENT_METHOD_NOT_ALLOWED`, `PAYMENT_AMOUNT_INVALID` inline | 7 |
| DW-ORD-08 | My collections | `/collections` | SR | P, D | Track own collections awaiting handover | List: retailer, method, amount, time, status `PENDING_VERIFICATION` / `VERIFIED` / `REJECTED` (+ reason); total cash pending handover | Open | — | 7 |

### 4.5 Inventory

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-INV-01 | Stock overview | `/inventory` | OWN, WM, WS, ACC; SR (availability emphasis) | D, T | On hand, reserved, available per warehouse | Warehouse selector limited to the user's assigned warehouses (`user_warehouses`, D60; Owners see all), DataTable (product, on_hand, reserved, available, unit toggle base/case), low-stock highlight, category filter | Open ledger, receive, request adjustment, start count, export (stock balances) | Numbers shown in chosen unit with base in tooltip; no warehouse assigned → "Ask your Owner to assign you to a warehouse" | 4 |
| DW-INV-02 | Product stock ledger | `/inventory/:warehouseId/:productId` | OWN, WM, WS, ACC (read) | D | Movement history | Movements table: time, type (`OPENING_BALANCE`, `RECEIPT`, `RESERVE`, `RELEASE`, `DISPATCH`, `DELIVERY_RETURN`, `CUSTOMER_RETURN`, `ADJUSTMENT_IN`, `ADJUSTMENT_OUT`), qty ±, on_hand / reserved after, actor, reason, reference link | Filter by type/date, export | `RESERVE`/`RELEASE` visually marked "reserved only" | 4 |
| DW-INV-03 | Goods receipts | `/inventory/receipts` | WS, WM; read OWN, ACC | D | Receipt history | Table: number, supplier ref, warehouse, lines, actor, time | New receipt | Assigned warehouses only (D60) | 4 |
| DW-INV-04 | New goods receipt | `/inventory/receipts/new` | WS, WM | D, T | Record stock received | Warehouse, supplier reference, line entry by scan or search, unit selector, qty stepper, batch notes | Post receipt (confirm summary) | Idempotency-Key; retry after network error does not double-post | 4 |
| DW-INV-05 | Adjustment requests | `/inventory/adjustments` | OWN, WS, WM (request); OWN, WM (approve) | D, T | Request and approval queue | Tabs by state `PENDING`, `APPROVED`, `REJECTED`; product, warehouse, ± qty, reason (`CYCLE_COUNT` with system vs counted qty, `DAMAGED`, `EXPIRED`, `LOST`, `FOUND`, `OTHER`), requester, "Self-approved" flag; filter by count | Approve, reject (reason) | Approve hidden on own request when another user can approve ("Another approver is needed"; `ADJUSTMENT_SELF_APPROVAL`). Sole-Owner tenants (D45): the Owner sees **Approve own request** with a warning that it is flagged `SELF_APPROVED` in the audit log and listed in the weekly owner report; `STOCK_INSUFFICIENT` when an `ADJUSTMENT_OUT` would push on_hand below reserved | 4 |
| DW-INV-06 | New adjustment request | `/inventory/adjustments/new` | OWN, WS, WM | T, D | Request `ADJUSTMENT_IN`/`ADJUSTMENT_OUT` | Product (scan), warehouse (assigned only), signed qty in case + pieces, reason pick list `DAMAGED`, `EXPIRED`, `LOST`, `FOUND`, `OTHER` (+ note) | Submit (→ `PENDING`) | Copy: approved `DAMAGED`/`LOST` adjustments also open an `ADJUSTMENT` discrepancy for review; use a cycle count (DW-INV-07) for count differences | 4 |
| DW-INV-07 | Cycle count | `/inventory/counts/:id` (start at `/inventory/counts/new`) | OWN, WS, WM | T | Blind count of counted qty per product (D30, D60) | Count header with state `DRAFT` / `SUBMITTED` / `CLOSED`; warehouse (assigned only), scope (category or product list), barcode input, per product: counted stepper in case + pieces; system qty hidden while `DRAFT` (to avoid anchoring); after submit: system vs counted, variance per line, link to each `CYCLE_COUNT` request | Start count (→ `DRAFT`), save lines (any time while `DRAFT`), submit (→ `SUBMITTED`; system qty snapshot; each variance becomes a `CYCLE_COUNT` adjustment request) | Count becomes `CLOSED` automatically when all its requests are decided; lines with no variance still count toward stock accuracy; `STOCK_COUNT_INVALID` for duplicate product or negative qty | 4 |
| DW-INV-08 | Cycle count history | `/inventory/counts` | OWN, WS, WM, ACC (read) | D | Past counts and accuracy | Table: date, warehouse, counter, state (`DRAFT` / `SUBMITTED` / `CLOSED`), lines counted, lines with variance, accuracy % (share of counted lines without variance) | Open, resume draft | — | 4 |

### 4.6 Warehouse: pick, pack, dispatch

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-WH-01 | My pick tasks | `/warehouse/tasks/mine` | WS, WM | T | Work queue | Large cards for tasks assigned to me or unassigned in my warehouses (D60): order number, retailer, route, trip date, line count, priority, task state (`PENDING`, `IN_PROGRESS`); sorted by trip departure | Start picking (task → `IN_PROGRESS`, order → `PICKING`; self-assigns if unassigned) | Empty: "No tasks assigned. Pull to refresh"; reconnect auto-refresh | 5 |
| DW-WH-02 | Task assignment | `/warehouse/tasks` | WM | D, T | Assign pick tasks for `ACCEPTED` orders | Table grouped by route/trip date; staff workload counters | Assign, reassign, bulk assign | Unassigned count badge in nav | 5 |
| DW-WH-03 | Picking | `/warehouse/tasks/:id/pick` | WS, WM | T | Line-by-line pick with verification | Barcode input (always focused, hardware scanner or camera), line list sorted by bin/category, per line: required qty (case + pieces), picked stepper, status (pending, picked, short); short-pick reason pick list | Scan, confirm line, mark short, finish picking | Wrong barcode → error vibration + red line "Scanned Mango Juice 250ml; this line needs Mango Juice 1L"; pending writes retry on reconnect, Finish disabled until synced | 5 |
| DW-WH-04 | Pack confirmation | `/warehouse/tasks/:id/pack` | WS, WM | T | Confirm packed quantities | Summary: lines picked vs ordered, shorts with reasons, package count stepper | Confirm packed (task → `COMPLETED`, order → `PACKED`; short qty `RELEASE`) | Shorts create discrepancies (shown as notice) | 5 |
| DW-DSP-01 | Dispatch board by trip | `/warehouse/dispatch` | WM; OWN read | D | Plan and dispatch delivery trips (D5) | Date picker; columns = trips by trip state (`PLANNED`, `DISPATCHED`, `RETURNED`, `CLOSED`; `CANCELLED` hidden by default) showing route, driver, vehicle note, order count, value; plus a "Packed, not on a trip" column; order cards | Create trip (`PLANNED`), move order to trip (drag or menu), assign driver, dispatch trip (trip → `DISPATCHED`, all orders → `DISPATCHED`), cancel a `PLANNED` trip, open check-in for `RETURNED` trips | Dispatch blocked if a trip contains non-`PACKED` orders; keyboard alternative to drag; badge on trips `RETURNED` and awaiting check-in | 5 |
| DW-DSP-02 | Trip detail | `/warehouse/trips/:id` | WM; read OWN, WS | D, T | One trip | Trip state badge, stops in order, orders, driver, loading checklist, live delivery outcomes (`PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED` as synced), returns and collections recorded on the trip, last sync time from the driver's device | Change driver/date/orders (`PLANNED` only), print loading sheet, dispatch, **Mark returned** for the driver (D44) | Mark returned refused with `DELIVERIES_UNRESOLVED` while any delivery is `PENDING` (list shown); "Driver last synced 2 h ago" warning | 5 |
| DW-DSP-03 | Trip check-in | `/warehouse/trips/:id/check-in` | WM | T, D | Count everything that came back on the vehicle (D24): undelivered qty (short, refused, failed), excess free units (D25) and goods of returns collected on the trip (D29, D43) | Check-in sheet from the API, in three sections: (1) Undelivered: expected qty per product, blind counted stepper; (2) Free-goods excess per free line: recalculated `floor(paid_delivered_qty / X) × Y` vs picked free qty (D58); (3) Returns collected on the trip, still `REQUESTED`: per return **Approve and receive** or **Reject**, with `GOOD` / `DAMAGED` per line; difference column with mismatch flag | Confirm check-in: posts `DELIVERY_RETURN` for counted undelivered goods; approved returns go `REQUESTED` → `APPROVED` → `RECEIVED` in one step (`CUSTOMER_RETURN`, `CREDIT_NOTE` at receipt (D42), `DAMAGED` units written off by `ADJUSTMENT_OUT` reason `DAMAGED`, D26); rejected returns are not restocked and open a `REJECTED_RETURN` discrepancy, with goods going back to the retailer on a later trip (D56); each count difference opens a `CHECK_IN_VARIANCE` discrepancy; trip → `CLOSED` | Available only for `RETURNED` trips; `TRIP_CHECK_IN_INCOMPLETE` highlights the missing product or return; a partial save keeps counts | 6 |
| DW-DSP-04 | Failed deliveries | `/warehouse/failed` | WM; OWN (cancel) | D | Handle `DELIVERY_FAILED` orders | Table: order, retailer, reason, attempt count, driver note, checked in (yes/no) | Reschedule (WM: → `PACKED`, RESERVE again, add to a later trip), cancel (WM, OWN: → `CANCELLED`, reason) | Reschedule enabled only after the trip is `CLOSED` (`ORDER_DELIVERY_RETURN_PENDING`) | 6 |

### 4.7 Delivery PWA (Delivery staff, phone, offline-capable)

All routes are under `/delivery`, in a separate code-split bundle (< 150 KB JS, D17), and the service worker caches the app shell. Section 6 has the offline details.

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-DLV-01 | My trip | `/delivery` | DS (WM can act as fallback) | P | Today's assigned trip(s) | Trip card: route, date, vehicle, trip state, stops done/total, goods-on-vehicle summary (undelivered + returns), cash/cheque collected total to hand over; sync chip | Open stops, refresh, **Back at warehouse** (online action: trip `DISPATCHED` → `RETURNED`, D44) | Back at warehouse disabled while actions are queued ("Send 2 waiting actions first") or any stop is still `PENDING` (`DELIVERIES_UNRESOLVED`); offline → cached trip with "Saved at 07:42"; no trip → "No trip assigned for today" | 6 |
| DW-DLV-02 | Stop list | `/delivery/trips/:id` | DS | P | Ordered stops | List: sequence, shop name, address landmark, phone, order count, outcome chip (`deliveries` states `PENDING`, `DELIVERED`, `PARTIALLY_DELIVERED`, `FAILED`), queued-action icon | Open stop, call, open map link | Outcomes update locally at once, with a queued icon until synced | 6 |
| DW-DLV-03 | Stop detail | `/delivery/stops/:deliveryId` | DS | P | What to hand over | Retailer, orders, lines with qty in cases + pieces, free goods marked, total value (informational) | Deliver all, deliver with changes, fail, record return, record collection | Large bottom action bar | 6 |
| DW-DLV-04 | Confirm delivered (all) | `/delivery/stops/:id/confirm` | DS | P | One-tap full delivery | Summary, optional receiver name | Confirm (queues a `CONFIRM` action with full quantities) | Toast "Saved on phone. Will sync." when offline | 6 |
| DW-DLV-05 | Deliver with changes (short / refused) | `/delivery/stops/:id/partial` | DS | P | Record delivered, short and refused qty per line | Per paid line: delivered stepper defaulting to full qty, and for the difference a choice of **Missing in vehicle** (short) or **Refused** plus a reason (damaged, wrong item, not ordered, other); free lines nested under their paid line are recalculated live as `floor(paid_delivered_qty / X) × Y`, capped at the free qty picked (D25, D58), with the text "Free items reduced to 1 because 12 of 20 delivered" | Confirm (queues a `CONFIRM` action → `PARTIALLY_DELIVERED` after sync; the INVOICE is posted for the delivered value) | delivered + short + refused must equal dispatched (checked on the phone; `DELIVERY_QUANTITY_MISMATCH` otherwise); if every line is 0 → suggest "Record as failed instead"; the server's corrected free qty replaces the local one after sync | 6 |
| DW-DLV-06 | Record failed delivery | `/delivery/stops/:id/fail` | DS | P | Failure with reason | Reason pick list `SHOP_CLOSED`, `RETAILER_REFUSED`, `NO_PAYMENT`, `ADDRESS_NOT_FOUND`, `VEHICLE_ISSUE`, `OTHER` (+ note), shown with translated labels | Confirm (queues a `FAIL` action → `DELIVERY_FAILED` after sync) | Confirm dialog; goods stay on the goods-on-vehicle list for check-in | 6 |
| DW-DLV-07 | Record return at stop | `/delivery/stops/:id/return` | DS | P | Record goods the retailer hands back during the visit (D29) | Lines limited to the retailer's delivered order lines (qty ≤ delivered − already returned), qty stepper, condition `GOOD` / `DAMAGED`, reason; existing portal requests for this retailer listed first ("Collect this request") | Save return (queues a `RETURN` action) → creates a `returns` record in `REQUESTED`, or marks the existing request as collected; goods travel on the trip | Copy: "Checked and credited at the warehouse"; no credit shown to the driver; `RETURN_QUANTITY_EXCEEDS_DELIVERED` → conflict notice after sync | 6 |
| DW-DLV-10 | Record collection (driver) | `/delivery/stops/:id/collect` | DS | P | Record cash or cheque handed over by the retailer (D32) | Method `CASH` / `CHEQUE`, amount (numeric keypad), cheque number, retailer's balance as cached at sync time | Save (queues a `COLLECT` action with its own idempotency key, D59) → payment `PENDING_VERIFICATION`, source `FIELD`, `collectedBy` = me | Works offline; trip summary shows the total to hand over to the Accountant | 6 |
| DW-DLV-08 | Sync status and queue | `/delivery/sync` | DS | P | Trust in offline work | Online/offline state, last sync time, queued actions list (type `CONFIRM` / `FAIL` / `RETURN` / `COLLECT`, stop, device time, status: queued / sending / synced / failed / conflict) | Sync now, view conflict | Never offers "delete queued action" (data loss); failed items retry automatically; `CLOCK_SKEW_SUSPECTED` warning → "Check your phone's date and time" | 6 |
| DW-DLV-09 | Conflict notice | sheet | DS | P | Explain server-wins outcome (D9) | Plain explanation, what was saved, what the server has, who changed it; driven by per-action results `DELIVERY_INVALID_TRANSITION`, `DELIVERY_NOT_ASSIGNED`, `RETURN_QUANTITY_EXCEEDS_DELIVERED` | Acknowledge, call warehouse manager | Acknowledgement is stored locally; the notice also goes to the WM | 6 |

### 4.8 Returns

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-RET-01 | Returns list | `/returns` | WM, OWN; SR (own retailers); ACC, WS read | D | All return records: portal requests, and returns recorded by a sales rep or driver (D27, D29) | Tabs by state `REQUESTED`, `APPROVED`, `REJECTED`, `RECEIVED`; retailer, order, value, source (portal / sales rep / driver), "on trip" marker | Open, record return for retailer (OWN, SR, WM) | Returns after delivery are separate records; the order keeps its final state | 6 |
| DW-RET-02 | Return detail / approval | `/returns/:id` | approve/reject: WM, OWN; receive: WM | D, T | Decide and receive | Lines: qty requested vs received, condition `GOOD` / `DAMAGED` per line, linked delivery and invoice, credit value preview (photos after MVP) | Approve (`REQUESTED` → `APPROVED`, no ledger effect yet); reject with reason (→ `REJECTED`); **Mark received** in a warehouse (`APPROVED` → `RECEIVED`: `CUSTOMER_RETURN` for all lines, `ADJUSTMENT_OUT` reason `DAMAGED` for damaged lines, and the `CREDIT_NOTE`, D26, D42) | Goods arriving on a trip are handled at trip check-in (DW-DSP-03); `RETURN_INVALID_TRANSITION` (e.g. receive before approve) → refresh | 6 |

### 4.9 Receivables

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-AR-01 | Retailer balances | `/receivables` | ACC, OWN; SR (own routes, read) | D | Who owes what | Table: retailer, route, credit limit, balance, open orders value (D22), headroom, last payment date, pending collections; over-limit highlight | Open statement, record payment, export | Balances are `retailer_balances`, a running balance (D33); no ageing and no invoice allocation in MVP | 7 |
| DW-AR-02 | Retailer statement | `/receivables/:retailerId` | ACC, OWN, SR read | D | Ledger of `receivable_entries` | Running balance; entry types `OPENING_BALANCE`, `INVOICE` (delivery invoice no.), `PAYMENT`, `CREDIT_NOTE`, `ADJUSTMENT`; date range; links to order/return/payment | Record payment, request adjustment, print/PDF, share to retailer | Append-only: no edit/delete; corrections via adjustment; payments are not matched to specific invoices (D33) | 7 |
| DW-AR-03 | Record payment | side sheet | ACC | D | Enter a received payment | Retailer, amount, method `CASH` / `CHEQUE` / `BANK_TRANSFER` / `MOBILE_WALLET`, reference, paid on, note | Save (Idempotency-Key) → created `VERIFIED`, posts `PAYMENT` at once | `POSSIBLE_DUPLICATE_PAYMENT` warning (same retailer, method and reference within 30 days) with a link to the earlier payment; `CURRENCY_MISMATCH`, `PAYMENT_AMOUNT_INVALID` inline | 7 |
| DW-AR-04 | Payments to verify | `/receivables/payments?status=PENDING_VERIFICATION` | ACC | D | Verify retailer-submitted references (source `PORTAL`) and confirm field-collection handovers (source `FIELD`, D32) | Two tabs: **Retailer references** (retailer, amount, method, reference, submitted at) and **Field collections** grouped by collector (driver or sales rep): each collection plus the total to hand over; a handover check where the Accountant ticks the items received | Verify (→ `VERIFIED`, posts `PAYMENT`; amount can be corrected, audited), reject (→ `REJECTED`, reason shown to the retailer or collector); bulk-verify one collector's handover | `PAYMENT_INVALID_TRANSITION` when someone else already decided → refresh; empty: "Nothing to verify" | 7 |
| DW-AR-05 | Receivable adjustment requests | `/receivables/adjustments` | ACC request; OWN approve | D | `receivable_adjustment_requests` (D54): approval posts the `ADJUSTMENT` ledger entry | Tabs `PENDING` / `APPROVED` / `REJECTED`; retailer, signed amount, reason, requester, "Self-approved" flag | Request (ACC), approve/reject (OWN) | Requester cannot approve own (`RECEIVABLE_ADJUSTMENT_SELF_APPROVAL`) unless they are the only user holding the approving permission (a sole Owner who also holds the Accountant role, D45): then "Approve own request" with the `SELF_APPROVED` warning; nothing posts until approval | 7 |

### 4.10 Control: audit, discrepancies, dashboard, notifications

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-AUD-01 | Audit log | `/audit` | OWN, WM, ACC | D | Trace any change in under a minute | Filters (user incl. `system:<job-name>`, entity type, entity id, action, date range, "self-approved only"), table: time, actor, action, entity, reason, request id, `SELF_APPROVED` flag | Open entry | Large ranges: cursor pagination, no total count | 7 |
| DW-AUD-02 | Audit entry diff | side sheet | OWN, WM, ACC | D | Before/after | Field-level diff table, links to entity | Copy request id | Sensitive fields masked | 7 |
| DW-DIS-01 | Discrepancies | `/discrepancies` | OWN, WM (resolve); WS, ACC (read) | D | Open exceptions | State `OPEN` / `RESOLVED`; type `SHORT_PICK`, `CHECK_IN_VARIANCE`, `REJECTED_RETURN`, `ADJUSTMENT`, `RECONCILIATION`; warehouse (assigned only), product, qty/value, age | Open | Default filter: `OPEN` | 7 |
| DW-DIS-02 | Discrepancy detail | `/discrepancies/:id` | OWN, WM | D | Investigate and resolve | Facts, linked records, ledger excerpt; for `REJECTED_RETURN`: a reminder to send the goods back to the retailer on a later trip (D56) | Resolve with resolution `WRITTEN_OFF`, `FOUND`, `CHARGED_TO_STAFF`, `SUPPLIER_CLAIM` or `NO_ACTION` + note (may link an adjustment request) | Resolution never edits stock directly; `DISCREPANCY_ALREADY_RESOLVED` → refresh | 7 |
| DW-DASH-01 | Owner dashboard | `/dashboard` | OWN | D, P | Business at a glance | KPI tiles (today's orders and value, `ON_HOLD` count, deliveries today done/failed, low-stock count, open discrepancies, total receivables, payments to verify, self-approvals this week (D45)), orders-by-status bar chart, 14-day throughput line, drill-down links | Drill down (filtered lists) | Each tile has its own error state; partial failure does not blank the page; data may be up to 60 s old (shown) | 7 |
| DW-DASH-02 | Role home widgets | `/` | WM, ACC (`dashboard.read`) | D, P | Role summary | WM (assigned warehouses): tasks unassigned, packed not on a trip, trips awaiting check-in, failed deliveries; ACC: payments to verify, adjustment requests pending, receivables total | Drill down | Sales reps have no dashboard: their home is My routes today; before Sprint 7, role home = primary list | 7 |
| DW-NOT-01 | Notification centre | bell panel, `/notifications` | all staff | D, P | In-app notifications | List: unread first, type icon, text, time, link | Mark read, open | Polling interval; no push in MVP | 7 |
| DW-NOT-02 | Notification preferences | `/account/notifications` | all staff | D | Choose email vs in-app per event | Matrix: events × channels | Save | Mandatory notifications (security) locked on | 7 |

### 4.11 Settings, users and roles

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| DW-SET-01 | General settings | `/settings/general` | OWN | D | Same fields as DW-ONB-02 after go-live | Form | Save | Currency read-only after first order | 2 |
| DW-SET-02 | Ordering rules | `/settings/ordering` | OWN | D | Manual discount cap, credit check default | Form with impact text: "The cap applies to the manual discount only, after any rule discount" (D60); read-only note "Possible duplicates: same retailer, products and quantities within 10 minutes" (D23) | Save | Changes apply to new submissions only (stated) | 3 |
| DW-SET-03 | Retailer portal settings | `/settings/portal` | OWN | D | Portal on/off, show balance & statement (`portalShowBalance`, default on, D38), allow payment references, return window (`returnWindowDays`, default 7, D50), **SMS when an order is dispatched** (`smsOnDispatch`, default off, D31), branding | Toggles, return window input, daily SMS cap (read-only; set per plan by the platform team), today's SMS usage split into one-time codes and dispatch SMS | Save | Helper text (D51): "At 90% of the daily SMS cap, dispatch SMS stop so that login codes keep working. At 100%, codes stop too and you are alerted"; banner when either threshold is reached | 8 |
| DW-SET-04 | Users | `/settings/users` | OWN; WM read | D | Staff list | Table: name, login method (email / phone), email or phone, roles (add-on `ORDER_APPROVER` shown as a chip), warehouses, status (invited, active, deactivated), last login | Invite, deactivate, resend invitation | `LAST_OWNER` → "You can't deactivate the last Owner" | 1 |
| DW-SET-05 | User detail / roles | `/settings/users/:id` | OWN | D | Assign roles and scopes | Role checkboxes (multi-role allowed; permissions come only from roles, D53), add-on role `ORDER_APPROVER` (only with Sales representative), assigned warehouses (`user_warehouses`, required for Warehouse staff and Warehouse manager, D60), route assignments link, login method (read-only after acceptance) | Save, force logout | Self role change warning; warning when removing the last other approver ("Self-approvals will be flagged", D45) | 1 |
| DW-SET-06 | Invite user | dialog | OWN | D | Invite by email or phone (D46) | Name, login method (`EMAIL_PASSWORD` / `PHONE_OTP`), email or phone, roles, warehouses | Send (email link or SMS link) | `CONFLICT_DUPLICATE` (`email`/`phone`); `PLAN_LIMIT_REACHED` | 1 |
| DW-SET-07 | Roles and permissions (read-only) | `/settings/roles` | OWN | D | Explain what each role can do | Matrix role × permission from `GET /roles` (names exactly as the API permission map) | — | Fixed roles in MVP plus the `ORDER_APPROVER` add-on | 1 |
| DW-SET-08 | Tax rates | `/settings/tax` | OWN; all staff read | D | Tax categories and rates (D34) | Toggle `pricesIncludeTax` (default on) with a live example ("Price 115 incl. 15% tax = 100 + 15"); `tax_rates` table: category code, name, rate %; product count per category | Add, edit rate, archive | Rate change applies to orders priced after the change; existing lines keep their stored rate and amount (stated); `TAX_RATE_IN_USE` on archive; statutory invoice formats are post-MVP | 2 |

### 4.12 Retailer portal

| ID | Screen | Route | Roles | Device | Purpose | Key components / data | Key actions | States worth noting | Sprint |
|---|---|---|---|---|---|---|---|---|---|
| RP-AUTH-01 | Phone login | `/login` | RU | P | Enter phone number | Country code preset from tenant, numeric keypad (`inputmode="tel"`), language switch, tenant portal address shown for bookmarking (D50) | Send code | Arrives from the invitation SMS link (D50); unknown number → same neutral message ("If this number is registered you'll get a code") plus "Ask your distributor to add you"; `OTP_RATE_LIMITED` → wait time | 8 |
| RP-AUTH-02 | Verify OTP | `/login/verify` | RU | P | Enter 6-digit code (D2) | Single `one-time-code` input (autofill + paste), 5-min expiry countdown, resend after 60 s timer, attempts left from `attemptsRemaining` | Verify, resend, change number | Challenge states `ACTIVE` / `VERIFIED` / `EXPIRED` / `LOCKED` (D28): `OTP_EXPIRED` → resend; `OTP_TOO_MANY_ATTEMPTS` → back to RP-AUTH-01; `OTP_RESEND_TOO_SOON` → timer; `OTP_DAILY_CAP_REACHED` or `SMS_DELIVERY_FAILED` → "Can't send codes right now. Call {distributor phone}" | 8 |
| RP-HOME-01 | Home | `/` | RU | P | Fast path to reorder and status | Greeting with shop name, active orders (status badge), "Reorder last order", balance card (if enabled), pending payment references | Reorder, track, browse | Offline: cached last-known orders with timestamp | 8 |
| RP-CAT-01 | Catalogue | `/catalogue` | RU | P | Browse and add | Search (name, local name), category chips (two levels), text-first product rows (small thumbnail optional, lazy), own price per unit, scheme badge ("Buy 10 get 1"), availability hint (In stock / Low / Out; never exact numbers), inline add stepper | Add to cart, open product | Virtualised list; slow network → skeleton rows; offline → cached catalogue read-only, Add disabled with reason | 8 |
| RP-CAT-02 | Product | `/catalogue/:productId` | RU | P | Details and unit choice | Name EN/BN, unit selector (piece/case with factor), price per unit, scheme explanation, availability hint | Add to cart | — | 8 |
| RP-CART-01 | Cart | `/cart` | RU | P | Review lines (server-side cart) | Lines with stepper and unit, free goods line auto-added under its paid line and labelled, line discount from the best-value rule (D49), subtotal, totals | Change qty, remove, checkout | Price changed since added → inline notice; availability hint per line (`IN_STOCK` / `LOW` / `OUT`) before checkout (D21); `CART_VERSION_CONFLICT` → cart reloads with a notice | 8 |
| RP-CHK-01 | Checkout | `/checkout` | RU | P | Confirm order | Delivery address (read-only from profile), next delivery day for route, note to distributor, totals | Place order (Idempotency-Key), reduce to available | Network drop during submit → "Checking your order…" then resolves via key replay; no duplicate order. `STOCK_INSUFFICIENT` (paid lines, D21) → sheet "Some items are not available in the quantity you wanted" listing each line as wanted → available, with **Order what's available** (primary) and **Edit cart**; no backorders. `FREE_GOODS_REDUCED` (D48) → note on the confirmation: "You'll get 2 free items instead of 3 (limited stock)"; `CART_EMPTY` → back to catalogue | 8 |
| RP-CHK-02 | Order placed | `/orders/:id/placed` | RU | P | Confirmation | Order number, status, expected delivery day | Track order, continue shopping | If `ON_HOLD`: "Under review. Your distributor will confirm this order soon", with no internal reason (D50) | 8 |
| RP-ORD-01 | My orders | `/orders` | RU | P | History | List: number, date, total, retailer-facing status | Open, reorder | Empty → "Browse catalogue" | 8 |
| RP-ORD-02 | Order tracking | `/orders/:id` | RU | P | Status and contents | Simplified timeline (Placed → Confirmed → Being packed → On the way → Delivered), lines delivered vs ordered after delivery, delivery invoice link | Reorder, request return (after delivery), cancel (only `SUBMITTED`/`ON_HOLD`) | Mapping table in §8.4; status is in-portal only, plus an optional SMS at `DISPATCHED` when the tenant enables it (D31); no email | 8 |
| RP-ACC-01 | Balance and statement | `/account/balance` | RU | P | What I owe | Balance, credit limit (optional per tenant), statement entries (simplified labels), pending payment references | Submit payment reference | On by default; hidden entirely when the tenant disables it (D38); a running balance, not per-invoice (D33); field collections by drivers or sales reps show as "Payment received by {name}, being confirmed" | 8 |
| RP-ACC-02 | Submit payment reference | `/account/payments/new` | RU | P | Tell distributor about a payment | Amount, method (`BANK_TRANSFER`, `MOBILE_WALLET`), transaction reference, paid on | Submit (→ `PENDING_VERIFICATION`) | Shows "Your balance changes after the distributor verifies this"; cash or cheque handed to a driver or sales rep is recorded by them, not here | 8 |
| RP-ACC-03 | My payment references | `/account/payments` | RU | P | Status of submitted references | List with `PENDING_VERIFICATION` / `VERIFIED` / `REJECTED` (+ reason) | Resubmit corrected | — | 8 |
| RP-RET-01 | Request return / report problem | `/orders/:id/return` | RU | P | Return or report a delivery discrepancy | Pick lines from delivered order, qty stepper (≤ delivered − already returned), condition (good / damaged), reason (damaged, expired, wrong item, short delivered), note; "You can request a return until {date}" | Submit (→ `REQUESTED`) | Available for `returnWindowDays` after delivery (default 7, D50): the button is hidden after the window, and `RETURN_WINDOW_EXPIRED` is shown if the window closes while the form is open; copy explains that the driver or sales rep collects the goods on the next visit | 8 |
| RP-RET-02 | My returns | `/returns` | RU | P | Status of requests | Retailer labels for `REQUESTED` (Requested), `APPROVED` (Approved, awaiting pickup), `REJECTED` (Not accepted + reason), `RECEIVED` (Received, credit note value) | Open | Credit appears on the balance only at `RECEIVED` | 8 |
| RP-PRO-01 | Profile and language | `/account` | RU | P | Shop details, language, log out | Shop name, address (read-only; "ask distributor to change"), phone, language English / বাংলা, log out | Change language, log out | — | 8 |
| RP-SYS-01 | Offline / error screen | inline | RU | P | Friendly failure | Message, retry, cached-data link | Retry | Never a browser error page; the service worker serves the shell | 8 |

**Screen count:** 89 distributor-web screens (including dialogs and side sheets) and 17 retailer-portal screens.

---

## 5. Key user flows

### 5.1 Tenant onboarding to go-live

The Platform admin creates the tenant (`PROVISIONING`, then `ACTIVE`) and the first Owner invitation in the control plane. Everything after that happens in `distributor-web`.

```mermaid
flowchart TD
    A[Owner opens invitation email from the platform team] --> B[DW-AUTH-04 Accept invitation]
    B --> C[DW-ONB-01 Setup overview]
    C --> D[DW-ONB-02 Business settings: currency, time zone, locale, go-live date]
    D --> E[DW-ONB-03 Ordering and tax rules: discount cap, tax rates, prices include tax]
    E --> F[DW-ONB-04 Warehouses]
    F --> G[DW-ONB-05 Imports in order]
    G --> G1[Categories] --> G2[Products] --> G3[Routes] --> G4[Retailers] --> G5[Price lists]
    G5 --> G6[Opening stock per warehouse]
    G6 --> G7[Opening retailer balances]
    G7 --> H{All imports succeeded?}
    H -- No --> I[DW-MD-14 Download error report, fix CSV, re-upload] --> G
    H -- Yes --> J[DW-ONB-06 Invite team: email or phone login, roles, warehouses]
    J --> K[DW-ONB-07 Go-live review]
    K --> L[Confirm go-live]
    L --> M[Wizard read-only; opening imports closed, corrections by adjustments only]
```

Acceptance: a design-partner Owner with prepared CSVs completes this flow in one working session. The onboarding-time metric (D20) runs from tenant creation to go-live.

### 5.2 Sales rep creates an order on a route visit

1. The sales rep opens the app on a phone and lands on **DW-ORD-06 My routes today** (route chosen by weekday).
2. They tap the retailer; the "visited" marker is set locally. They choose **New order** or **Reorder last**.
3. **DW-ORD-03** opens with the retailer preselected. The credit panel shows limit, balance, open orders and available credit. From now on, every change autosaves to the phone (D47): if the rep loses signal or the browser reloads, the draft is still there.
4. The rep adds products by search or barcode. Each line shows the resolved price and the rule giving the largest discount (D49), for example "Buy 10 get 1: 1 free added". The free-goods line appears automatically, nested under its paid line (D58).
5. Optionally they apply a manual discount, taken after the rule discount. The cap meter (manual discount only, D60) turns amber above the tenant cap and shows "Will go ON_HOLD".
6. They tap **Submit**. The `Idempotency-Key` is generated when the draft is created and reused on retry.
7. If stock cannot cover a paid line, the submit is refused with `STOCK_INSUFFICIENT` and the order stays `DRAFT` (D21). The short lines turn red with "Available: 6 pcs", and the rep taps **Reduce to available**, which resubmits. There are no backorders; the rep can tell the retailer what is missing. A short *free* line does not block the submit: it is reduced, and a `FREE_GOODS_REDUCED` note tells the rep how many free units the retailer will get (D48).
8. Result toast: `ACCEPTED` ("Stock reserved") or `ON_HOLD` with every hold reason that applies (`CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE`, D57). The rep returns to the route list, and the retailer shows "Ordered".
9. If the retailer pays cash or by cheque during the visit, the rep taps **Record collection** (DW-ORD-07). The payment is `PENDING_VERIFICATION` until the Accountant confirms the handover (D32).
10. If the network drops mid-submit: "Checking…", then an automatic retry with the same key, which was generated when the draft was created. The draft is never lost; if the rep is still offline, the draft stays on the device with "Not sent yet" and a badge on My routes today.

### 5.3 Order ON_HOLD (credit limit or another hold reason), then approval

```mermaid
flowchart TD
    S[Order SUBMITTED] --> V{Validations}
    V -- "stock cannot cover a paid line" --> SI[Refused: STOCK_INSUFFICIENT, stays DRAFT, offer reduce to available] --> S
    V -- "free line short" --> FR[Free qty reduced, warning FREE_GOODS_REDUCED] --> V2{Soft rules}
    V -- "stock OK" --> V2
    V2 -- "balance + open orders + this order > credit limit" --> H[ON_HOLD, holdReasons includes CREDIT_LIMIT]
    V2 -- "same retailer, products and qty within 10 min" --> HD[ON_HOLD, holdReasons includes POSSIBLE_DUPLICATE]
    V2 -- all pass --> A[ACCEPTED + RESERVE]
    HD --> N
    H --> N[Notification to Owner and approvers; badge on Review queue]
    N --> Q[DW-ORD-04 Review queue: shows balance, open orders, this order, limit]
    Q --> D{Decision}
    D -- Approve --> A2[ACCEPTED + RESERVE]
    D -- Reject with reason --> R[REJECTED]
    D -- Edit order first --> E[Edit lines in ON_HOLD, re-evaluated on save] --> V
    A2 --> X{Stock sufficient?}
    X -- No --> H2[Stays ON_HOLD, message: insufficient stock for 2 lines]
    X -- Yes --> P[Visible in warehouse task assignment]
    R --> T[Creator notified; retailer sees Not accepted with reason]
    H --> X1[Portal shows Under review, no internal reason]
```

"Open orders" means orders in `ACCEPTED`, `PICKING`, `PACKED` and `DISPATCHED` that are not yet invoiced (D22). Several reasons can apply at once (`holdReasons[]`, D57); the review queue shows them all and an approval clears all of them. An `ON_HOLD` order must be approved by someone other than its creator, except an Owner (D35). For a sales rep with the add-on role `ORDER_APPROVER` (D53), the Approve button is hidden on their own orders and a tooltip explains why (`ORDER_SELF_APPROVAL` if forced). The retailer only ever sees "Under review" (D50).

### 5.4 Pick, pack and dispatch a trip

1. **WM**, on **DW-WH-02**: `ACCEPTED` orders grouped by route and trip date. They bulk-assign orders to Warehouse staff.
2. **WS**, on **DW-WH-01** (tablet): taps a task, then **Start picking**. The order becomes `PICKING`.
3. **DW-WH-03**: scan the product barcode. The matching line highlights and the qty stepper defaults to the required qty. Confirm. A mismatched scan gives an error tone and a red message.
4. If stock is missing: **Mark short**, enter the picked qty and pick a reason. This creates a discrepancy, and the stock release happens at pack.
5. **DW-WH-04**: review picked vs ordered, enter the package count, then **Confirm packed**. The order becomes `PACKED`, with `RELEASE` for short qty.
6. **WM**, on **DW-DSP-01**: creates the trip (`PLANNED`) for route + date and assigns the driver and vehicle note. They move `PACKED` orders into the trip and set the stop order on **DW-DSP-02**.
7. **Dispatch trip** (confirm dialog listing orders and value). The trip becomes `DISPATCHED`, all orders become `DISPATCHED` with `DISPATCH` movements, and the trip is pushed to the driver's device on next sync. If the tenant enabled dispatch SMS, each retailer gets one SMS (D31).

### 5.5 Driver delivers offline, with a partial delivery and a later sync

```mermaid
sequenceDiagram
    participant D as Driver phone (PWA)
    participant Q as IndexedDB queue
    participant S as Server
    D->>S: Morning sync (online at warehouse): trip, stops, orders cached
    Note over D: Connection lost on route
    D->>Q: Stop 1: CONFIRM all delivered (key k1, occurred_at 10:05)
    D->>Q: Stop 2: CONFIRM with 2 cases refused (key k2, 10:40)
    D->>Q: Stop 2: COLLECT cash 5,000 (key k3, 10:42)
    D->>Q: Stop 3: FAIL, SHOP_CLOSED (key k4, 11:15)
    D->>Q: Stop 4: RETURN, 2 pcs DAMAGED (key k5, 11:40)
    Note over D: Chip shows Offline, 5 actions waiting
    Note over D: Connection back
    Q->>S: POST /deliveries/sync, k1 to k5 with occurred_at and sequence
    S-->>Q: k1 OK DELIVERED, INVOICE posted
    S-->>Q: k2 OK PARTIALLY_DELIVERED, INVOICE for delivered value, free qty recalculated
    S-->>Q: k3 OK payment PENDING_VERIFICATION
    S-->>Q: k4 OK DELIVERY_FAILED
    S-->>Q: k5 OK return REQUESTED
    Q-->>D: Chip shows All synced 11:52
    D->>S: Back at warehouse (queue empty, no PENDING stops): trip RETURNED
```

No stock moves when the driver records outcomes; undelivered goods stay "on the trip" (D24). Back at the warehouse, the driver taps **Back at warehouse** (trip → `RETURNED`) and hands over the cash for Accountant verification. The WM then performs **DW-DSP-03 Trip check-in**: refused, failed and excess free quantities are counted and posted as `DELIVERY_RETURN`. The return from stop 4 arrives as `REQUESTED`; the WM approves and receives it in one step (D43), which posts `CUSTOMER_RETURN`, the `CREDIT_NOTE` (D42) and `ADJUSTMENT_OUT` reason `DAMAGED`. If the WM rejects it instead, the goods are not restocked and a `REJECTED_RETURN` discrepancy reminds the team to take them back to the retailer (D56). Count differences become `CHECK_IN_VARIANCE` discrepancies, and the trip becomes `CLOSED`. If the driver's phone is dead, the WM marks the trip returned on DW-DSP-02 (D44).

### 5.6 Failed delivery and reschedule

1. The driver records **Failed** on DW-DLV-06 with the reason `SHOP_CLOSED` (a queued `FAIL` action, then synced). The order becomes `DELIVERY_FAILED`.
2. The WM and the order creator are notified. The order appears on **DW-DSP-04 Failed deliveries**.
3. The vehicle returns (trip `RETURNED`), and the WM checks in goods on **DW-DSP-03**. `DELIVERY_RETURN` is posted for all counted qty and the trip becomes `CLOSED` (D24).
4. The WM chooses either:
   - **Reschedule**: the order becomes `PACKED` with `RESERVE` again for the returned qty. It appears in "Packed, not on a trip" on the dispatch board, where it goes into the next trip for that route.
   - **Cancel**: the order becomes `CANCELLED` (reason required). The goods were already returned.
5. The retailer portal shows "Delivery not completed" with the reason, and later "On the way" again if the order is rescheduled.

### 5.7 Retailer orders on a phone

1. The retailer opens the link from their invitation SMS, or the bookmarked address shown on the login screen (D50).
2. **RP-AUTH-01**: enter phone → **RP-AUTH-02**: the code is autofilled from the SMS, then Verify. The session persists (refresh cookie), so the next visit skips login.
3. **RP-HOME-01**: tap **Reorder last order**, or browse **RP-CAT-01**.
4. Add items with inline steppers. The scheme badge and the auto-added free line are visible in the **RP-CART-01** cart.
5. **RP-CHK-01**: **Place order** (Idempotency-Key). **RP-CHK-02** shows the order number.
6. If an item ran out while the retailer was shopping, checkout returns `STOCK_INSUFFICIENT`. The sheet offers **Order what's available** (D21). If only free goods ran short, the order goes through and the confirmation explains the smaller free quantity (`FREE_GOODS_REDUCED`, D48). An `ON_HOLD` order shows "Under review" only (D50).
7. Tracking on **RP-ORD-02**. The status updates whenever the page is opened (no push and no email). If the tenant enabled it, one SMS arrives when the order is `DISPATCHED` (D31), unless the tenant has used 90% of its daily SMS cap (D51).

Target: under 2 minutes on a low-end phone over slow 4G, measured in a usability test with the design partner's retailers.

### 5.8 Retailer submits a payment reference and the accountant verifies it

```mermaid
flowchart TD
    R1[Retailer pays by bank or mobile wallet] --> R2[RP-ACC-02 Submit amount, method, reference, date]
    R2 --> R3[Payment PENDING_VERIFICATION; balance unchanged; shown as pending]
    R3 --> A1[Accountant: notification + DW-AR-04 queue]
    A1 --> A2{Matches bank or wallet record?}
    A2 -- Yes --> A3[Verify: VERIFIED, PAYMENT entry posted, balance reduced]
    A2 -- No --> A4[Reject with reason: REJECTED]
    A3 --> R4[Retailer sees Verified; balance updated]
    A4 --> R5[Retailer sees Rejected + reason; can resubmit corrected]
    F1[Driver or sales rep records cash or cheque collection] --> F2[Payment PENDING_VERIFICATION, collected_by set]
    F2 --> F3[Collector hands cash or cheque to Accountant]
    F3 --> A5[DW-AR-04 Field collections tab: tick items received]
    A5 --> A3
```

Field collections (D32) use the same verification queue. The Accountant confirms the physical handover, not a bank record. Payments the Accountant records directly are created `VERIFIED`.

### 5.9 Stock adjustment request and approval

1. **WS** finds 3 damaged cases. On **DW-INV-06**: scan the product, pick the warehouse, enter the counted vs system qty, choose the reason "Damaged" and submit.
2. The request appears in **DW-INV-05 Pending**, and the WM is notified.
3. **WM** (not the requester) opens it and sees the product ledger excerpt and the request. They approve, which posts `ADJUSTMENT_OUT` and an audit entry, or reject with a reason.
4. If the requester *is* the WM, the Approve button is hidden for them ("Another approver is needed"), and the request goes to another WM or the Owner. Only when the Owner is the sole user who can approve may they approve their own request; it is flagged `SELF_APPROVED` and appears in the weekly owner report (D45).
5. The requester is notified of the outcome. Approved `DAMAGED`, `LOST` and `CYCLE_COUNT` adjustments also open an `ADJUSTMENT` discrepancy for review.

**Variant: cycle count (D30, D60).** WS starts a count on **DW-INV-07** (`DRAFT`), scans each product in the chosen scope and enters the counted qty; the system qty stays hidden. On submit (`SUBMITTED`), the system qty is snapshotted and every variance becomes a `PENDING` adjustment request with reason `CYCLE_COUNT` (system and counted qty attached), which enters the same approval queue at step 2. When all its requests are decided, the count becomes `CLOSED`. Lines without variance count toward the stock accuracy metric.

### 5.10 Return requested in the portal, collected and received

1. Within the return window (`returnWindowDays`, default 7, D50), the retailer opens a delivered order on **RP-ORD-02** and taps **Request return**. On **RP-RET-01** they choose lines, qty, condition and reason. The return is `REQUESTED`.
2. The WM or Owner reviews it on **DW-RET-02** and approves (`APPROVED`) or rejects with a reason (`REJECTED`, shown to the retailer).
3. On the next visit, the driver (DW-DLV-07, "Collect this request") or the sales rep collects the goods. A driver can also record a return the retailer hands over unannounced, which creates a new `REQUESTED` return (D29).
4. At trip check-in (DW-DSP-03), or on DW-RET-02 for goods brought in another way, the WM counts and sets `GOOD`/`DAMAGED` per line, then marks the return `RECEIVED`. This posts `CUSTOMER_RETURN`, posts the `CREDIT_NOTE` to the retailer's balance (only now, D42), and writes off damaged units with `ADJUSTMENT_OUT` reason `DAMAGED` (D26, D27). A visit-recorded return that was never approved is approved and received in one step at check-in (D43), or rejected, which opens a `REJECTED_RETURN` discrepancy (D56).
5. The retailer sees "Received" with the credit amount on **RP-RET-02** and in their balance.

---

## 6. Delivery PWA offline UX

### 6.1 What is cached

| Data / asset | Cache | When refreshed | Retention |
|---|---|---|---|
| App shell, delivery route bundles, fonts (Latin + Bengali subset), icons | Service worker precache | On new release (prompt "Update ready, will apply after sync") | Until next version |
| Assigned trips for today and tomorrow, their stops, orders, lines, retailer contact and address landmark | IndexedDB `trips` store | On open, on reconnect, pull-to-refresh, and every 5 min when online | Until trip closed + 7 days |
| Retailer balances for the trip's retailers (as of last sync; shown only on DW-DLV-10) | IndexedDB, with trip | With trip | With trip |
| Action queue: `CONFIRM` (line quantities incl. short and refused), `FAIL`, `RETURN`, `COLLECT` (D59) | IndexedDB `queue` store, each entry with `idempotency_key`, `occurred_at` (device time), payload, status, attempts | Written immediately on action | Synced entries kept 7 days for the history view |
| Reason lists and message strings (EN/BN) | Precache | On release | — |
| Product names for return picker (retailer's recent deliveries) | IndexedDB | With trip | With trip |

The app never caches other roles' screens, receivables or full catalogue in the delivery bundle. Logging out with unsynced actions is blocked: "3 deliveries not yet sent. Connect to the internet before logging out." **Back at warehouse** is an online-only action, not a queued one. It is disabled while actions are queued or any stop is still `PENDING` (`DELIVERIES_UNRESOLVED`), because trip check-in needs every outcome (D24, D44).

### 6.2 Sync indicator

A persistent chip in the delivery top bar, also announced to screen readers through `aria-live="polite"` when it changes:

| State | Visual (colour + icon + text) | Meaning |
|---|---|---|
| Synced | Green, check icon, "All saved · 11:52" | Queue empty, last successful sync time |
| Offline | Grey, cloud-off icon, "Offline · 3 waiting" | No connection; actions are stored on the phone |
| Syncing | Blue, spinner, "Sending 2 of 3…" | Queue draining in order |
| Attention | Amber, warning icon, "1 needs attention" | Conflict or permanent error; tap → DW-DLV-08 |
| Stale data | Amber text under trip title, "Trip saved at 07:42" | Cached data older than 30 minutes while offline |

Saving an action always gives immediate local feedback: the outcome chip updates and a toast says "Saved on phone". The UI never waits on the network to let the driver move to the next stop.

### 6.3 Queued actions list (DW-DLV-08)

- Newest first, grouped by stop. Each row shows the action type icon, shop name, time (device), and status: `queued`, `sending`, `synced`, `failed (retrying)` or `conflict`.
- **Sync now** button (disabled when offline; shows why).
- Automatic retry with exponential backoff (5 s → 5 min), and on `online` events, on app focus and on Background Sync where supported.
- Permanent errors (validation, permission) move to `conflict`/attention with a plain explanation. Queued entries are never silently dropped and the driver cannot delete them.
- Actions are sent in batches of at most 100 through `POST /deliveries/sync`, in `occurred_at` order with a device `sequence`. The server applies them in order per delivery, records `received_at`, and returns a result per action, so one conflicting action never blocks the others (D9).
- A `CLOCK_SKEW_SUSPECTED` warning (device time more than 5 minutes ahead) shows a one-time hint: "Your phone's clock looks wrong. Please check the date and time".

### 6.4 Conflict notice (DW-DLV-09)

The server state wins (D9). Example: the WM cancelled order #1042 while the driver, offline, recorded it as delivered.

> **This delivery could not be saved**
> Order 1042 was cancelled by Karim (Warehouse manager) at 10:20, before your delivery at 10:35 reached the system.
> Your record has been kept for the warehouse manager to review.
> **What to do:** keep the goods on the vehicle. They will be counted at check-in.
> [OK, understood] [Call warehouse]

- The notice opens automatically on the next app focus after sync and stays in the list with the `conflict` status.
- A discrepancy is raised for the WM with the driver's rejected action attached.
- Wording avoids blame and tells the driver exactly what to do with the physical goods.

### 6.5 Auth while offline

The access token is held in memory only (D12), so a reload while offline cannot call the API. The PWA still opens from cache and shows the cached trip. Actions keep queuing. On reconnect the app performs a silent refresh with the `__Host-rt` cookie before draining the queue. If the refresh fails (session expired), DW-AUTH-05 asks the driver to sign in again (usually a phone OTP, D46; this needs a connection and counts toward the SMS cap) and the queue is kept and sent after login. Queued actions are bound to the user id; a different user logging in on the same phone cannot send them (shown as "Waiting for {name} to sign in").

---

## 7. Shared component inventory (design system)

Components live in `packages/ui` (shadcn/ui base, shared tokens). Each has a Storybook story with EN and BN content, an RTL story, and an axe check.

| Component | Variants / props | Key behaviour and rules | Used in |
|---|---|---|---|
| **DataTable** | dense (desktop), comfortable (tablet), card list (phone) | Server cursor pagination; sort, filters, column visibility synced to URL; virtualised over 100 rows; sticky header; row actions menu; skeleton rows; keyboard row navigation | All lists |
| **FiltersBar** | chips, date range, entity pickers, saved views | Filters as removable chips; "Clear all"; collapses into a side sheet on phone | Lists |
| **StatusBadge** | one per canonical state | Colour + icon + translated label; never colour alone; exact state key in `data-state` for tests | Orders, trips, payments, returns, counts, jobs |
| **HoldReasonChips** | `CREDIT_LIMIT`, `DISCOUNT_CAP`, `POSSIBLE_DUPLICATE` | One amber chip per reason (several can apply, D57); staff app only, never in the portal (D50) | Order list, detail, review queue |
| **SelfApprovalNotice** | — | Warning panel with the "Approve own request" action shown only to a sole Owner (D45); states that the approval is flagged `SELF_APPROVED` and reported weekly | Adjustment queues |
| **MoneyDisplay** | amount (minor units), currency, sign, emphasis | Intl formatting by locale and tenant currency; tabular numerals; negative in text and sign, not just red; credits labelled | Totals, statements |
| **QuantityDisplay** | base qty + product units | Shows "3 cases + 4 pcs (76 pcs)"; base qty in tooltip/secondary text; grams/ml formatted as kg/L above 1,000 | Orders, stock, picking |
| **UnitSelector** | segmented (≤ 3 units) or select | Shows conversion factor ("Case · 24 pcs"); remembers the last unit per product per user | Order create, cart, receipt |
| **QuantityStepper** | sizes M (desktop), L (48 px, tablet/phone) | − / + buttons with direct numeric input (`inputmode="numeric"`); min/max; long-press repeat; announced value | Everywhere qty changes |
| **BarcodeInput** | hardware scanner (keyboard wedge), camera (where supported) | Auto-focus and refocus after each scan; detects fast keystroke bursts ending with Enter; audio + vibration feedback; manual entry fallback; never steals focus from open dialogs | Picking, receipt, product form, order create |
| **Stepper (wizard)** | horizontal (desktop), vertical (phone) | Step status from data; resume where left off | Onboarding |
| **ConfirmDialog** | default, destructive, typed-confirmation | States consequence ("Reserved stock will be released"); reason field when required; focus trap; Escape cancels | Cancel, reject, dispatch, go-live |
| **ReasonPicker** | radio list + "Other" text | Localised reason codes, sent as codes and not free text | Short pick, fail, reject, adjust |
| **Timeline** | vertical; compact for portal | Status history: state badge, actor, time (relative + absolute on hover), reason | Order detail, tracking, trips |
| **EmptyState / ErrorState / OfflineState / PermissionDenied** | per context | Message + one primary action; error shows request id (staff only) and Retry | All views |
| **SyncChip and QueueList** | see §6 | Delivery PWA only | Delivery |
| **Toast** | success, info, warning, error | Polite live region; 5 s; errors persist until dismissed; never the only place a critical error appears | Global |
| **SideSheet** | end-aligned (logical) | Quick view/edit without leaving list; full-screen on phone | Payment record, audit diff |
| **KPITile** | value, delta, trend sparkline, link | Each tile loads and errors independently; numeric value in text for screen readers | Dashboards |
| **Charts** | bar (orders by status), line (throughput) | Status colours match StatusBadge; data table toggle for accessibility; no charts in portal or delivery bundles | Dashboard |
| **ShortageSheet** ("reduce to available") | staff (inline lines), portal (bottom sheet) | Lists each `STOCK_INSUFFICIENT` paid line as wanted → available (`availableBase`); one primary action that reduces lines and resubmits with a new idempotency key (D21); a separate non-blocking note for `FREE_GOODS_REDUCED` (D48) | Order create, checkout |
| **DuplicateCompare** | — | Side-by-side lines of the held order and the earlier order, with differences highlighted (D23) | Review queue |
| **CountEntry** | — | Blind count: system qty hidden while the count is `DRAFT`; variance chip after submit | Cycle count, trip check-in |
| **ConditionToggle** | `GOOD` / `DAMAGED` | Segmented control, 48 px; damaged shows the write-off consequence text | Returns, check-in, PWA return |
| **CreditPanel** | compact, full | Limit, balance, open orders (D22), this order, headroom bar; amber/red thresholds with text | Order create, review queue |
| **DiscountCapMeter** | — | Shows manual discount % vs cap; label "Will go ON_HOLD" above cap | Order create |
| **ConnectionBanner** | staff (blocking writes), portal (read-only mode) | Appears after 2 failed requests or `offline` event; disappears on recovery | Apps |

### 7.1 Order state colours

One colour per state, from design tokens and always paired with an icon. Each token pair must reach 4.5:1 text contrast on its tinted background in light mode.

| State | Token | Colour | Icon | Staff label (EN) |
|---|---|---|---|---|
| `DRAFT` | `status.draft` | Grey | pencil | Draft |
| `SUBMITTED` | `status.submitted` | Blue | send | Submitted |
| `ON_HOLD` | `status.onHold` | Amber | pause | On hold |
| `ACCEPTED` | `status.accepted` | Indigo | check | Accepted |
| `REJECTED` | `status.rejected` | Red | x-circle | Rejected |
| `PICKING` | `status.picking` | Violet | hand/box | Picking |
| `PACKED` | `status.packed` | Teal | package | Packed |
| `DISPATCHED` | `status.dispatched` | Cyan | truck | Dispatched |
| `DELIVERED` | `status.delivered` | Green | check-double | Delivered |
| `PARTIALLY_DELIVERED` | `status.partial` | Olive/lime-dark | half-check | Partially delivered |
| `DELIVERY_FAILED` | `status.failed` | Orange | alert-triangle | Delivery failed |
| `CANCELLED` | `status.cancelled` | Slate (dark grey) | ban | Cancelled |

### 7.2 Other entity state colours (D28, D54, D55, D60)

These reuse the same tokens so meaning stays consistent: amber means "waiting for someone", green means "done", red means "refused" and slate means "void".

| Entity | State → token |
|---|---|
| `pick_tasks` | `PENDING` → submitted (blue); `IN_PROGRESS` → picking (violet); `COMPLETED` → delivered (green); `CANCELLED` → cancelled (slate) |
| `delivery_trips` | `PLANNED` → submitted (blue); `DISPATCHED` → dispatched (cyan); `RETURNED` → onHold (amber, "awaiting check-in"); `CLOSED` → delivered (green); `CANCELLED` → cancelled (slate) |
| `deliveries` | `PENDING` → draft (grey); `DELIVERED` → delivered; `PARTIALLY_DELIVERED` → partial; `FAILED` → failed (orange) |
| `returns` | `REQUESTED` → onHold (amber); `APPROVED` → accepted (indigo); `REJECTED` → rejected (red); `RECEIVED` → delivered (green) |
| `stock_adjustment_requests` | `PENDING` → onHold; `APPROVED` → delivered (with a "Self-approved" marker when flagged); `REJECTED` → rejected |
| `payments` | `PENDING_VERIFICATION` → onHold; `VERIFIED` → delivered; `REJECTED` → rejected |
| `discrepancies` | `OPEN` → failed (orange); `RESOLVED` → delivered (green) |
| `import_jobs` | `QUEUED` → draft; `VALIDATING` → submitted (spinner); `FAILED` → rejected; `COMPLETED` → delivered; `CANCELLED` → cancelled |
| `export_jobs` | `QUEUED` → draft; `RUNNING` → submitted (spinner); `FAILED` → rejected; `COMPLETED` → delivered; `EXPIRED` → cancelled (slate) |
| `stock_counts` | `DRAFT` → draft; `SUBMITTED` → onHold (awaiting decisions); `CLOSED` → delivered |
| `receivable_adjustment_requests` | `PENDING` → onHold; `APPROVED` → delivered; `REJECTED` → rejected |

---

## 8. Content and localisation rules

### 8.1 Strings

- Every UI string lives in message files (`en.json`, `bn.json`) with ICU MessageFormat for plurals and variables. Keys are namespaced by feature (`orders.create.submit`).
- English and Bangla both ship at launch in both apps (D37). Every key needs both before a screen is "done", and a missing Bangla key fails CI in every app. Bangla copy is reviewed by a native speaker from the design partner each sprint, not machine-translated at the last minute.
- Product and category names are data with EN/BN fields. The UI shows the user's language and falls back to the other.
- Canonical state keys are never shown raw to users. They map to labels per app (staff vs retailer, §8.4).
- Examples:

| Key | English | Bangla |
|---|---|---|
| `orders.create.submit` | Submit order | অর্ডার জমা দিন |
| `orders.hold.creditBanner` | This order is on hold: it goes over the credit limit by {amount}. | অর্ডারটি অপেক্ষমাণ: ক্রেডিট সীমা {amount} ছাড়িয়ে গেছে। |
| `delivery.sync.offline` | Offline · {count, plural, one {# waiting} other {# waiting}} | অফলাইন · {count}টি অপেক্ষায় |
| `delivery.saved` | Saved on phone. Will send when online. | ফোনে সংরক্ষিত। ইন্টারনেট পেলে পাঠানো হবে। |
| `portal.home.reorder` | Order again | আবার অর্ডার করুন |
| `portal.balance.due` | You owe {amount} | আপনার বাকি {amount} |
| `orders.stock.reduce` | Reduce to available | যতটুকু আছে ততটুকু নিন |
| `orders.freeGoods.reduced` | Free items reduced to {qty} (limited stock) | স্টক কম থাকায় ফ্রি পণ্য কমে {qty}টি |
| `portal.order.underReview` | Under review | পর্যালোচনা চলছে |
| `payments.collection.pending` | Waiting for the Accountant to confirm the handover | হিসাবরক্ষকের নিশ্চিতকরণের অপেক্ষায় |
| `portal.otp.sent` | We sent a 6-digit code to {phone} | {phone} নম্বরে ৬ সংখ্যার কোড পাঠানো হয়েছে |

### 8.2 Formatting

- **Money:** stored as minor units plus currency. Format with `Intl.NumberFormat(locale, {style:'currency', currency: tenant.currency})`. Never hard-code `৳` or BDT. For the `bn-BD` and `en-IN`/`en-BD` locales, use South Asian grouping (1,00,000), which Intl provides for these locales; Playwright snapshots verify it.
- **Digits:** the Bangla locale shows Bengali digits (০–৯) for amounts, quantities and dates in the portal and delivery UI. **Identifiers are always Latin digits**: order numbers, SKUs, barcodes, phone numbers, OTP codes and payment references. Numeric inputs accept both digit sets and normalise them.
- **Dates/times:** stored in UTC and displayed in the tenant time zone. Relative time ("10 min ago") appears in lists with the absolute time on hover or long-press. Delivery queue items show the device time (`occurred_at`).
- **Phone numbers:** stored as E.164 and displayed in national format with the country preset from the tenant.
- **Quantities:** shown in the chosen unit plus the base unit; never as decimals of a case.
- **Tax:** follow the tenant's `prices_include_tax` (D34). When it is true, show prices "incl. tax" and show the tax amount as a breakdown line in totals. When it is false, show net prices and add the tax line. Order lines always show the stored rate, so later rate changes never alter history.

### 8.3 Tone

- Plain, short, action-first: "Scan the next item", not "Please proceed to scan the subsequent item".
- Retailer portal: warm and respectful, no jargon ("Being packed", not `PICKING`; "Under review", never the internal hold reason, D50).
- Warehouse and delivery: imperative, one instruction per screen.
- Errors say what happened, why (if known) and what to do next. They never blame the user and never show a stack trace or a raw code. Staff screens may show a small request id for support.

### 8.4 Retailer-facing order status mapping

| Canonical state | Portal label | Shown in timeline as |
|---|---|---|
| `DRAFT` | (not shown; cart) | — |
| `SUBMITTED` | Placed | Placed |
| `ON_HOLD` | Under review (no reason shown, D50) | Placed → Under review |
| `ACCEPTED` | Confirmed | Confirmed |
| `REJECTED` | Not accepted (+ reason) | — |
| `PICKING`, `PACKED` | Being packed | Being packed |
| `DISPATCHED` | On the way | On the way |
| `DELIVERED` | Delivered | Delivered |
| `PARTIALLY_DELIVERED` | Delivered (some items not delivered) | Delivered with item detail |
| `DELIVERY_FAILED` | Delivery not completed (+ reason) | — |
| `CANCELLED` | Cancelled | — |

### 8.5 Error messages mapped from API error codes

API errors are RFC 9457 Problem Details with stable codes. The codes below are copied from the catalogue of record, [API design §8](../architecture/api-design.md#8-error-code-catalogue) (D52). The UI translates each code into a message key (`errors.<CODE>`), maps `errors[]` to form fields, and falls back to a message chosen by HTTP status for any code it does not know. Hold reasons and warnings are not errors and are listed separately.

| HTTP | Code | UI pattern | Message (EN) |
|---|---|---|---|
| 400 | `VALIDATION_FAILED` (field codes `REQUIRED`, `INVALID_FORMAT`, `MIN_VALUE`, `MAX_VALUE`, `MAX_LENGTH`, `PHONE_INVALID`, `EMAIL_INVALID`) | Inline field errors + summary at top | "Check the highlighted fields." Field: "Enter a valid phone number", etc. |
| 401 | `AUTH_REQUIRED`, `AUTH_TOKEN_EXPIRED`, `AUTH_TOKEN_INVALID` | Silent refresh, then DW-AUTH-05 | "Your session ended. Sign in again; your work is kept." |
| 401 | `AUTH_REFRESH_INVALID`, `AUTH_REFRESH_REUSED` | DW-AUTH-05 / login | "For your security, please sign in again." |
| 401 | `AUTH_INVALID_CREDENTIALS` | Form error (same text for every cause) | "Email or password is not right." |
| 423 | `AUTH_ACCOUNT_LOCKED` | Countdown from `Retry-After` | "Too many attempts. Try again in {time}." |
| 403 | `AUTH_ACCOUNT_DISABLED` | Full-page notice | "Your account is turned off. Ask your Owner." |
| 401 | `TENANT_MISMATCH` | Login page notice | "This account belongs to another workspace." |
| 403 | `TENANT_SUSPENDED` | Full-page notice | "This workspace is suspended. Contact your Owner." |
| 403 | `CSRF_TOKEN_INVALID`, `ORIGIN_NOT_ALLOWED` | Silent reload of the session, retry once; then generic error | "Something went wrong. Please reload the page." |
| 401 | `OTP_INVALID` | Field error with `attemptsRemaining` | "That code is not right. {n} tries left." |
| 410 | `OTP_EXPIRED` | Field error + Resend | "This code has expired. Send a new one." |
| 429 | `OTP_TOO_MANY_ATTEMPTS` | Back to phone entry | "Too many wrong codes. Request a new code." |
| 429 | `OTP_RESEND_TOO_SOON` | Resend timer | "You can request a new code in {seconds} s." |
| 429 | `OTP_RATE_LIMITED`, `RATE_LIMITED` | Countdown from `Retry-After` | "Too many tries. Try again in {time}." |
| 429 / 503 | `OTP_DAILY_CAP_REACHED`, `SMS_DELIVERY_FAILED` | Full message with distributor phone | Portal: "We can't send codes right now. Call {distributorPhone}." Staff: "Ask your manager." |
| 400 / 410 | `INVITATION_INVALID`, `INVITATION_EXPIRED` | Full-page message | "This invitation no longer works. Ask your Owner to send a new one." |
| 410 | `PASSWORD_RESET_TOKEN_INVALID` | Full-page message + link | "This reset link has expired. Request a new one." |
| 400 | `PASSWORD_POLICY_VIOLATION` | Field error | "Use at least 10 characters, and not a common password." |
| 403 | `PERMISSION_DENIED`, `IMPORT_TYPE_NOT_ALLOWED` | PermissionDenied state or toast | "You don't have permission to do this. Ask your Owner." |
| 404 | `NOT_FOUND` | Not-found state | "We couldn't find this record. It may have been removed." |
| 404 | `TENANT_NOT_FOUND` | Full-page message | "This address is not a workspace. Check the link." |
| 409 | `CONFLICT_DUPLICATE` | Field error on `data.field` | "This {field} is already used." |
| 412 | `VERSION_CONFLICT`, `CART_VERSION_CONFLICT` | Dialog "Reload latest", keeping the user's changes visible; cart reloads | "Someone else changed this record. Reload to see the latest version." |
| 428 | `PRECONDITION_REQUIRED` | Developer error; generic message | "Something went wrong. Please try again." |
| 400 / 409 / 422 | `IDEMPOTENCY_KEY_REQUIRED`, `IDEMPOTENCY_REQUEST_IN_PROGRESS`, `IDEMPOTENCY_KEY_REUSED` | In progress: keep "Checking…" and poll; others: log + generic error | "Still saving…" / "Something went wrong. Please try again." |
| 422 | `RESOURCE_ARCHIVED`, `ORDER_PRODUCT_INACTIVE` | Inline on the line | "This product is no longer available." |
| 422 | `PLAN_LIMIT_REACHED` | Dialog | "You've reached your plan's limit for {resource}." |
| 413 | `PAYLOAD_TOO_LARGE` | Upload error | "This file is too large." |
| 422 | `STOCK_INSUFFICIENT` | ShortageSheet (short lines with `availableBase`) + "Reduce to available" | Staff: "Not enough stock for {count} items. Reduce to what's available?" Portal: "Some items are not available in the quantity you wanted." |
| 409 | `ORDER_INVALID_TRANSITION`, `ORDER_NOT_EDITABLE` | Refresh record + toast with `currentStatus` | "This order is now {state}. The page has been updated." |
| 422 | `ORDER_EMPTY`, `CART_EMPTY` | Inline | "Add at least one product." |
| 422 | `ORDER_RETAILER_BLOCKED` | Banner on order form | "Orders for this retailer are blocked. Contact your Owner." |
| 400 | `ORDER_REASON_REQUIRED` | Field error in ReasonPicker | "Choose a reason." |
| 422 | `ORDER_SELF_APPROVAL`, `ADJUSTMENT_SELF_APPROVAL`, `RECEIVABLE_ADJUSTMENT_SELF_APPROVAL` | Toast (button should already be hidden) | "Someone else must approve your own request." |
| 409 | `ORDER_DELIVERY_RETURN_PENDING` | Inline on Reschedule | "Check in the trip first, then reschedule." |
| 422 | `PRICE_NOT_FOUND` | Inline on line | "This product has no price for this retailer." |
| 422 / 409 | `DISCOUNT_RULE_INVALID`, `CATEGORY_DEPTH_EXCEEDED`, `CATEGORY_IN_USE`, `UNIT_IN_USE`, `TAX_RATE_IN_USE` | Field error or blocking dialog with the reason | e.g. "Categories can only be two levels deep." |
| 422 | `IMPORT_VALIDATION_FAILED` (job status) | Import job detail with error report | "No rows were imported. Fix {count} errors and upload again." |
| 422 | `OPENING_IMPORT_AFTER_GO_LIVE` | Banner on imports | "Opening imports closed at go-live. Use a stock or balance adjustment instead." (D36) |
| 422 | `OPENING_IMPORT_ALREADY_APPLIED` | Error report row | "This {warehouse/product or retailer} already has an opening balance." |
| 409 / 410 | `IMPORT_NOT_CANCELLABLE`, `EXPORT_EXPIRED` | Toast / row state | "This job has already finished." / "This file has expired. Run the export again." |
| 409 / 422 | `PICK_TASK_INVALID_TRANSITION`, `PICK_QUANTITY_EXCEEDS_REQUIRED`, `PICK_LINES_INCOMPLETE` | Inline on the picking line; Finish disabled | "You picked more than needed." / "Confirm every line first." |
| 409 / 422 | `TRIP_INVALID_TRANSITION`, `TRIP_ORDER_NOT_PACKED`, `TRIP_ORDER_ROUTE_MISMATCH` | Dispatch board card error | "Order {number} is not packed yet." |
| 409 | `DELIVERIES_UNRESOLVED` | Back at warehouse disabled + list of pending stops | "Finish every stop before going back." |
| 422 | `TRIP_CHECK_IN_INCOMPLETE` | Highlight the missing product or return | "Count every item and decide every return." |
| 409 / 422 | `DELIVERY_INVALID_TRANSITION`, `DELIVERY_NOT_ASSIGNED`, `DELIVERY_QUANTITY_MISMATCH` (per sync action) | DW-DLV-09 conflict notice; mismatch blocked on the phone first | See §6.4 |
| 400 | `SYNC_BATCH_TOO_LARGE` | Internal: client splits the batch | — |
| 422 / 409 | `RETURN_QUANTITY_EXCEEDS_DELIVERED`, `RETURN_ORDER_NOT_DELIVERED`, `RETURN_INVALID_TRANSITION` | Inline on return lines / refresh | "You can return at most {qty}." |
| 422 | `RETURN_WINDOW_EXPIRED` | Portal: message, form closed | "Returns for this order closed on {date}. Call your distributor." |
| 422 | `STOCK_COUNT_INVALID` | Inline on count line | "This product is already in the count." |
| 409 | `ADJUSTMENT_INVALID_TRANSITION`, `RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION`, `PAYMENT_INVALID_TRANSITION`, `DISCREPANCY_ALREADY_RESOLVED` | Refresh + toast | "Someone already decided this. The page has been updated." |
| 422 | `PAYMENT_AMOUNT_INVALID`, `PAYMENT_METHOD_NOT_ALLOWED`, `CURRENCY_MISMATCH` | Field error | "Enter an amount above 0." / "Only cash or cheque can be collected in the field." |
| 409 / 422 | `RECEIPT_INVALID` | Inline on receipt line | "Quantity must be above 0." |
| 500 / 503 / network | `INTERNAL_ERROR`, `SERVICE_UNAVAILABLE`, no response | ErrorState with Retry; writes keep form state | "Couldn't connect. Your changes are kept. Retry." |

**Warnings** (`warnings[]` on successful responses, API §8.7): `FREE_GOODS_REDUCED` → non-blocking line note "Free items reduced to {qty} (limited stock)" (D48); `CLOCK_SKEW_SUSPECTED` → delivery hint to check the phone's clock; `POSSIBLE_DUPLICATE_PAYMENT` → amber notice with a link to the earlier payment, save still allowed.

**Hold reasons** (`holdReasons[]` on `ON_HOLD` orders, staff app only): `CREDIT_LIMIT` → "Over credit limit by {amount}"; `DISCOUNT_CAP` → "Manual discount {given}% is above the {cap}% cap"; `POSSIBLE_DUPLICATE` → "Looks like a repeat of order {number} from {minutes} min ago". The portal shows "Under review" only (D50).

---

## 9. Performance, accessibility and testing budgets

### 9.1 Budgets (D17 + Engineering Standards)

| App / area | LCP | INP | CLS | Initial JS (gzipped) | Test condition | Enforced by |
|---|---|---|---|---|---|---|
| distributor-web staff desktop pages | < 2.5 s | < 200 ms | < 0.1 | Per route chunk ≤ 250 KB (team target) | Broadband, desktop | Lighthouse CI + bundle-size check |
| distributor-web picking (tablet) | < 2.5 s | < 100 ms per scan → feedback (target) | < 0.1 | shared with staff | Wi-Fi, mid-range tablet | Playwright timing + manual |
| Sales-rep order pages (`/orders/my-routes`, `/orders/new`, `/collections/*`, D47) | < 3 s | < 200 ms | < 0.1 | **< 170 KB** (same as portal) | Slow 4G / fast 3G emulation, 4× CPU slowdown | Lighthouse CI, bundle-size check |
| Delivery PWA routes (`/delivery/*`) | < 3 s | < 200 ms | < 0.1 | **< 150 KB** | Slow 4G / fast 3G emulation, 4× CPU slowdown | Lighthouse CI, bundle-size check (fails build) |
| retailer-portal | < 3 s | < 200 ms | < 0.1 | **< 170 KB** (supersedes 200 KB in older docs) | Slow 4G / fast 3G, 4× CPU slowdown, low-end Android device in manual check | Lighthouse CI (performance ≥ 90, accessibility 100 on key pages), bundle-size check |
| API seen from UI | p95 < 300 ms reads, < 500 ms writes | — | — | — | Planned peak | Backend SLOs; UI shows skeleton after 300 ms, never a spinner before |

Practices: route-level code splitting; no chart library in portal/delivery bundles; Bengali font subset with `font-display: swap`; images lazy and ≤ 20 KB thumbnails (WebP/AVIF) in the portal; the catalogue is text-first; TanStack Query caches with sensible stale times so back-navigation is instant.

### 9.2 Accessibility

- WCAG 2.2 AA for both apps. axe runs in Storybook and in Playwright on every journey step, and any serious/critical violation fails CI.
- A manual keyboard-only pass and screen-reader spot checks (TalkBack on Android for the portal and delivery; NVDA for desktop) each sprint for new screens, plus a full audit in Sprint 9.
- Specific checks: focus not obscured by sticky footers; 24 px minimum targets (48 px in warehouse/delivery); OTP accessible authentication (paste/autofill); a dispatch board that works without drag; status not by colour alone; Bangla `lang="bn"` on Bangla content for correct screen-reader voice.

### 9.3 Playwright journeys (run before every production deploy)

| # | Journey | Viewport | Sprint |
|---|---|---|---|
| J1 | Staff login by email and by phone OTP (`PHONE_OTP` invitation by SMS), invitation acceptance, password reset | Desktop + phone | 1 |
| J2 | Onboarding: settings + tax rates → warehouse → product + opening stock import → go-live; opening import refused after go-live | Desktop | 2 |
| J3 | Sales rep creates order with a `BUY_X_GET_Y` free line → `ACCEPTED`; draft survives going offline and a reload; second order hits `STOCK_INSUFFICIENT` → reduce to available; short free line → `FREE_GOODS_REDUCED` | Phone (Pixel 5 size), slow 4G | 3 |
| J4 | Order over discount cap / credit → `ON_HOLD` → approve by Owner → `ACCEPTED`; repeat order within 10 min → `POSSIBLE_DUPLICATE`; order with two hold reasons shows both; creator (SR with `ORDER_APPROVER`) cannot approve own hold | Desktop | 3 |
| J5 | Goods receipt; adjustment request and approval by another user; sole-Owner self-approval flagged `SELF_APPROVED`; cycle count `DRAFT` → `SUBMITTED` with one variance → `CYCLE_COUNT` request → `CLOSED`; user sees only assigned warehouses | Desktop + tablet | 4 |
| J6 | Pick (barcode input) with a short pick → pack → trip → dispatch | Tablet + desktop | 5 |
| J7 | Delivery offline: go offline, confirm + partial (free qty recalculated) + fail + return + cash collection, go online, sync; conflict case | Phone, network emulation | 6 |
| J8 | Back at warehouse (blocked while queued / `DELIVERIES_UNRESOLVED`) → trip check-in with one count difference (`CHECK_IN_VARIANCE`), one visit return approved-and-received and one rejected (`REJECTED_RETURN`) → trip `CLOSED`; failed order rescheduled → re-dispatched → delivered | Mixed | 6 |
| J9 | Return request (portal) → `APPROVED` → collected on trip → `RECEIVED` with one `DAMAGED` line → credit note on statement | Phone + desktop | 6/8 |
| J10 | Retailer payment reference and driver cash collection → Accountant verifies both → balance updated | Phone + desktop | 7/8 |
| J11 | Retailer opens the invitation SMS link → OTP login → catalogue → cart → checkout → track (EN and BN); `ON_HOLD` order shows "Under review" without a reason; return refused after the return window | Phone, slow 4G | 8 |
| J12 | Permission matrix smoke against API §4.3: each role (and the `ORDER_APPROVER` add-on) sees only allowed nav items and gets permission-denied states on direct URLs | Desktop | 1, re-run 9 |

Usability testing: with the design partner (D19), at least 3 sessions each for picking (tablet), delivery (real phone, outdoors) and the retailer portal (retailers' own phones) before Sprint 9.

---

## 10. Open design questions

Resolved and closed. By Addendum A: retailer notifications (D31), trip lifecycle (D28), who approves returns (D27), cash collection (D32), opening imports after go-live (D36), duplicate window (D23), Bangla at launch (D37). By Addenda B and C:

| Former question | Resolution |
|---|---|
| Sales-rep offline capability | Drafts autosave to the device; submit needs a connection; portal mobile budgets (D47) |
| Retailer sees the hold reason? | No: "Under review" only (D50) |
| Staff without email | Phone + OTP login chosen per user at invitation (D46) |
| Who sets trip `RETURNED` | Driver's "Back at warehouse", WM as fallback; server guards with `DELIVERIES_UNRESOLVED` (D44) |
| Receiving an unapproved visit return at check-in | WM approves and receives in one step (D43); rejection → `REJECTED_RETURN` (D56) |
| Return window | `returnWindowDays`, default 7 (D50) |
| Best discount rule | Largest discount value; priority breaks ties (D49) |
| Free goods short at submit | Reduced with a `FREE_GOODS_REDUCED` warning; never refuses the submit (D48) |
| Discrepancy threshold for adjustments | Approved `DAMAGED`, `LOST` and `CYCLE_COUNT` adjustments always open an `ADJUSTMENT` discrepancy (API §6.10) |
| Fixed roles or custom | Fixed roles plus the add-on role `ORDER_APPROVER` (D53) |
| Self-approval in single-approver tenants | Allowed for the sole Owner, flagged `SELF_APPROVED`, weekly owner report (D45) |
| How retailers find the portal | Invitation SMS link; address shown on the login screen (D50) |
| Credit note timing | At `RECEIVED` (D42) |

Still open:

| # | Question | Why it matters | Proposed default | Owner / by |
|---|---|---|---|---|
| Q1 | Bengali digits in staff desktop UI, or only in portal and delivery? | Accountants may prefer Latin digits for reconciliation | Follow user locale; per-user "digits" preference | Designer, Sprint 0 |
| Q2 | Does a cycle count need to handle stock that moves between counting and submit? The system qty is snapshotted at submit (API §6.10), not when each line is counted. | Picking during a long count creates false variances | Warn on lines whose product had movements since the line was counted ("Recount"); no stock lock | Eng lead + designer, Sprint 4 |
| Q3 | Does a driver's field collection need a printed or SMS receipt for the retailer? | Trust and disputes over cash | In-portal "Payment received by {name}, being confirmed"; no SMS (SMS cap, D51) | PO with design partner, Sprint 6 |
| Q4 | Who can change the daily SMS cap: the Owner in settings or only the platform team per plan? The API exposes `smsDailyCap` in tenant settings but changes it through the platform endpoint. | Settings screen DW-SET-03 | Read-only for the Owner, with "Contact support to raise it" | PO, Sprint 8 |
| Q5 | Should the staff OTP login live on the same `/login` page as email (tabs) or be a separate entry point for drivers? | Driver confusion vs one login URL | Tabs on one page, remembering the last method per device | Designer, Sprint 1 |
| Q6 | How does a rejected visit return get back to the retailer (D56)? There is no "return to retailer" action on the trip. | Goods may sit in the warehouse | Track it through the `REJECTED_RETURN` discrepancy and a note on the next trip's loading sheet | PO + Eng lead, Sprint 6 |
