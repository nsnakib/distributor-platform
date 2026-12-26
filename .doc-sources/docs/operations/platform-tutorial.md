| | |
|---|---|
| **Status** | Draft: features are taken from the API contract (201 operations), the screens in the apps and the automated tests; the full stack has not been started by hand end to end for this guide |
| **Audience** | Whoever demonstrates, tests or hands over the system: product owner, project manager, a client's evaluator |
| **Owner** | Product and Backend lead |
| **Last updated** | 2026-12-23 |

# Distributor Platform: feature list and how to run it

## 1. What the system is

A web system for a **distributor** (a company that buys goods in bulk and sells them to many small shops). It covers the whole cycle from the shop's order to the money collected:

> shop orders → office approves → warehouse picks and packs → trip is dispatched → driver delivers (even without internet) → invoice posts → payment is collected and verified → statement and reports.

It is **multi-tenant**: many distributor companies share one system, each with its own web address (for example `demo.app.localhost`), and no company can see another's data (enforced in the database, not only in the screens). It works in **English and Bangla**.

Three applications:

| Application | Used by | Device |
|---|---|---|
| **Staff web app** (office and warehouse) | Owner, accountant, warehouse manager and staff, sales reps, order approvers | Desktop browser, tablet |
| **Delivery app** (inside the staff web app, `/delivery`) | Delivery staff (drivers) | Phone; installable; works offline |
| **Retailer portal** | Shop owners and their staff | Phone; installable; light and fast on slow networks |

The backend serves one REST API (`/api/v1`, described by `api-v1.yaml`); a platform console API exists for the operator who creates new distributor companies.

## 2. Who can do what (roles)

| Role | Typical person | Main abilities |
|---|---|---|
| OWNER | Distributor's owner | Everything in the company: settings, users, master data, approvals, reports |
| ACCOUNTANT | Accounts staff | Record and verify payments, balance adjustments, statements, audit log |
| WAREHOUSE_MANAGER | Warehouse head | Stock, receipts, adjustments, picking, trips and dispatch, discrepancies, audit log |
| WAREHOUSE_STAFF | Picker and packer | Pick tasks |
| DELIVERY_STAFF | Driver | Own trips, deliveries, returns at the door, field cash collection |
| SALES_REP | Field salesperson | Retailers and orders on their own routes |
| ORDER_APPROVER | Add-on role | Approve orders that are on hold |
| RETAILER_USER | Shop owner or staff | Retailer portal only: catalogue, cart, own orders, account, payments, returns |

A person who creates something may not approve it: payments, balance adjustments and returns need a **second person** (four-eyes). A sole Owner can approve their own adjustment, and it is flagged.

## 3. Feature list

Status key: **Built** (works and has automated tests), **Partial** (works with limits noted), **Not built** (designed, not yet in the product).

### 3.1 Companies, users and sign-in

| Feature | Status | Notes |
|---|---|---|
| Company address per tenant (`<name>.app.…`, `<name>.shop.…`) | Built | Tenant comes from the address, never from the request body |
| Staff sign-in by e-mail and password | Built | Lockout after repeated failures, password reset by e-mail |
| Staff and retailer sign-in by phone and one-time code (OTP) | Built | Codes by SMS; attempt limits and daily caps |
| Invite staff by e-mail or SMS link; accept, resend, revoke | Built | Invitation expires after 7 days |
| Roles and permissions, per-user warehouse assignment, deactivate and reactivate | Built | The last Owner cannot be removed |
| Own profile and language (English or Bangla) | Built | |
| Platform console: create a distributor company and invite its first Owner | Built (API) | Operator login with e-mail, password and TOTP; no console screens yet |
| Session list and revoke, Owner two-factor | Not built | Listed as open in the security review |

### 3.2 Master data

| Feature | Status | Notes |
|---|---|---|
| Categories (two levels), products, units (piece and case with a factor) | Built | Archive and restore; a unit factor cannot change once prices use it |
| Tax rates | Built | |
| Warehouses, routes, assigning sales reps to routes | Built | |
| Retailers: create, edit, block, unblock, archive, credit limit, price list | Built | Phone number is the portal login |
| Price lists with up to 500 prices per update; discount rules and schemes | Built | Tax-inclusive or exclusive per setting |
| CSV imports: categories, products, retailers, routes, price lists, opening stock, opening balances | Built | All-or-nothing, with an error report (row, column, reason); downloadable templates |
| Company settings (tax, ordering rules, portal visibility, SMS options) | Built | |
| Plan limits (users, warehouses, retailers) | Built | TRIAL 5 / 1 / 100, STANDARD 50 / 10 / 5000, ENTERPRISE unlimited |

### 3.3 Orders

| Feature | Status | Notes |
|---|---|---|
| Create an order for a retailer (staff), with price, discount and tax calculated by the system | Built | |
| Submit: the order is **accepted**, or **held** for review | Built | Holds: possible duplicate order, credit limit, discount cap |
| Approve, reject, edit while draft or held, cancel (with a reason once accepted) | Built | Full status history |
| Stock is reserved when an order is accepted and released on cancel or short pick | Built | |
| Reschedule after a failed delivery | Built | Re-reserves stock |
| Order list scoped to the user (a sales rep sees their routes) | Built | |

### 3.4 Warehouse and stock

| Feature | Status | Notes |
|---|---|---|
| Stock balances: on hand, reserved, available | Built | |
| Append-only stock ledger (every movement recorded, never edited) | Built | |
| Goods receipt | Built | |
| Stock adjustments with approval; cycle counts whose variances become adjustment requests | Built | |
| Pick tasks created automatically; assign, start, record picks, short pick, complete | Built | A short pick releases stock and opens a discrepancy |
| Cancel an order during picking or packing | Built | Releases what is still reserved |
| Nightly reconciliation of stock against the ledger, with alerts | Built | Metrics defined; not yet loaded into a live monitoring system |

### 3.5 Dispatch and delivery

| Feature | Status | Notes |
|---|---|---|
| Plan a delivery trip from packed orders of one route; change driver, vehicle note, date; replace orders | Built | |
| Dispatch a trip (all orders move to dispatched and stock leaves the warehouse) | Built | All-or-nothing |
| Optional SMS to each shop when its order is dispatched | Built | Off by default; once per order; daily cap |
| Delivery app: trip, stops, retailer address, lines | Built | Phone layout, large touch targets |
| Confirm delivered, partly delivered or refused quantities; fail a stop; record returns at the door | Built | Confirmation **posts the invoice** to the retailer's balance |
| **Works offline**: actions are queued on the phone and synced in batches of up to 100, each exactly once | Built | Tested; not yet tried on a range of real phones |
| Trip return and check-in: count returned goods, decide collected returns | Built | |
| Cash and cheque collection by the driver | Built | Waits for verification by the accountant |

### 3.5.1 Returns

| Feature | Status | Notes |
|---|---|---|
| Record a return for a delivered order; approve or reject; receive (stock back, damaged written off, credit note) | Built | Approver must differ from the requester |
| Retailer requests a return in the portal within the return window | Built | |

### 3.6 Money (receivables)

| Feature | Status | Notes |
|---|---|---|
| Running balance per retailer from an append-only ledger | Built | |
| Record a payment (accountant, verified at once) or verify a field collection (second person) | Built | The verifier must differ from the collector |
| Reject a payment with a reason | Built | No ledger effect |
| Balance adjustments (corrections) with approval | Built | Posts a signed adjustment entry |
| Opening balances import | Built | Only before go-live |
| Statement with opening balance, entries, running balance and closing balance | Built | On screen and JSON; **PDF statement not built** |
| Invoice document (`GET /orders/{id}/invoice`, PDF) | Not built | The invoice is a ledger entry today |

### 3.7 Retailer portal

| Feature | Status | Notes |
|---|---|---|
| Phone and OTP sign-in; installable app; Bangla and English | Built | |
| Catalogue priced for that retailer, categories, stock hint, active schemes | Built | No product images yet |
| Server-side cart with free-goods preview; place order | Built | The order follows the same hold and approval rules |
| Own orders with a timeline and delivery details; cancel while under review; reorder | Built | |
| Account: balance, credit limit, available credit, statement, invoices | Built | A distributor can hide balances |
| Submit a payment reference (bank transfer or mobile wallet) for verification | Built | |
| Request a return | Built | |
| Notifications | Partial | Viewing only; cannot be marked read yet |
| Choose a delivery date at checkout | Not built | |
| Size budget | Built | 151 KB (sign-in) and 162 KB (catalogue) compressed, limit 170 KB |

### 3.8 Control, reporting and operations

| Feature | Status | Notes |
|---|---|---|
| Owner dashboard: today's orders, pending work, low stock, receivables totals | Built | Cached for 60 seconds |
| Discrepancy list and resolution (short picks, count variances, check-in differences) | Built | |
| Audit log of every state change, newest first | Built | Checked by an automated completeness test |
| In-app notifications and e-mail for approvals needed, payments to verify, exports ready | Built | English and Bangla; delivered through a transactional outbox with retries |
| CSV exports (orders, stock balances, receivables), 7-day download | Built | No filters yet |
| Onboarding checklist and go-live date | Built | Go-live closes the opening imports |
| Rate limits per IP, user and company; idempotent writes (safe to retry) | Built | Limits are in memory per server |
| Security headers, size limit on requests, graceful shutdown, timeouts on outside calls | Built | |
| Load testing, penetration test, restore drill, production deployment | **Not done** | Scripts and documents drafted; see the go/no-go checklist |

## 4. Order life cycle (what the statuses mean)

| Order status | Meaning | Next |
|---|---|---|
| DRAFT | Being prepared | Submit |
| ON_HOLD | Needs a decision (duplicate, credit, discount) | Approve, reject or edit |
| ACCEPTED | Stock reserved; a pick task exists | Picking |
| PICKING, PACKED | Warehouse working, then ready for a trip | Plan trip |
| DISPATCHED | On the road; stock has left | Delivery |
| DELIVERED | Invoice posted to the retailer's balance | Payment, return |
| DELIVERY_FAILED | Shop closed or refused | Reschedule (back to PACKED) |
| REJECTED, CANCELLED | Ended | none |

Trips: PLANNED → DISPATCHED → RETURNED → CLOSED. Payments: PENDING_VERIFICATION → VERIFIED or REJECTED.

## 5. How to run it on your laptop

This starts everything on one laptop with throw-away passwords and fake SMS and e-mail inboxes. Nothing leaves the machine.

### 5.1 Requirements

| Tool | Check |
|---|---|
| Docker with `docker compose` | `docker compose version` |
| Java 25 in `$HOME/.local/jdks/jdk-25.0.5.1+2` | `ls $HOME/.local/jdks/jdk-25.0.5.1+2` |
| Node 24 and pnpm | `source ~/.nvm/nvm.sh; nvm use 24; pnpm -v` |
| Chrome | for the demo and the delivery app |

Free ports: 55432 (database), 8025 and 1025 (mail inbox), 8081 (SMS log), 9090 (fake file store), 8080 (backend), 5173 (staff app), 5174 (portal).

Open **four terminal windows**.

### 5.2 Terminal 1: database and fake services

```bash
cd "/home/bjit/WorkSpace/Learning Project"
docker compose up -d
docker compose run --rm flyway migrate
docker compose ps
```

Wait until `postgres` shows `healthy`. The migrate step applies the 22 database migrations and does nothing when they are already applied.

### 5.3 Terminal 2: backend

```bash
cd "/home/bjit/WorkSpace/Learning Project/backend"
export JAVA_HOME=$HOME/.local/jdks/jdk-25.0.5.1+2
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun
```

The first start compiles for a few minutes. When the log says the application started it also prints the demo logins. Test it:

```bash
curl -H "Host: demo.app.localhost" http://localhost:8080/api/v1/meta/version
```

Always keep `SPRING_PROFILES_ACTIVE=local`: the normal profile deliberately has no built-in database password and refuses to start without one.

Optional extra sample companies with products, prices, 20 retailers and stock: add `--args='--app.dev-seed.synthetic-tenants=3'` after `bootRun`. They are `synthetic-001` to `synthetic-003`; the Owner is `owner@synthetic-001.local` with password `synthetic-owner-password`.

### 5.4 Terminals 3 and 4: web apps

```bash
source ~/.nvm/nvm.sh; nvm use 24
cd "/home/bjit/WorkSpace/Learning Project/frontend"
pnpm install --frozen-lockfile                      # first time only
pnpm --filter @distributor/distributor-web dev      # terminal 3: staff app + delivery app
pnpm --filter @distributor/retailer-portal dev      # terminal 4: retailer portal
```

### 5.5 Addresses and logins

| What | Address | Login |
|---|---|---|
| Staff app | http://demo.app.localhost:5173 | `owner@demo.local` / `demo-owner-password` |
| Delivery app | http://demo.app.localhost:5173/delivery | Driver phone `+8801711000001` + code |
| Retailer portal | http://demo.shop.localhost:5174 | Phone `+8801711000002` + code |
| E-mail inbox (invitations, reset links) | http://localhost:8025 | none |
| SMS log (login codes) | `docker logs -f distributor-sms-sink-1` | none |

**Where phone codes appear:** nothing is texted. Ask for the code in the app, then read the 6-digit number from the SMS log.

### 5.6 Add demo data

The `demo` company starts with an Owner, a driver, one warehouse, one route and one retailer, but **no products, prices or stock**. As Owner: open **master / imports**, download the templates, fill a few rows, and upload in this order: categories, products, price lists, then opening stock (**stock / opening-import**). Or create products by hand under **master / products / new** and a price list under **master / price-lists**.

Note: the demo company is on the TRIAL plan (one warehouse, five staff, 100 retailers).

### 5.7 Stop and reset

| Goal | Command |
|---|---|
| Stop apps | `Ctrl+C` in terminals 2, 3 and 4 |
| Stop database, keep data | `docker compose stop` |
| Wipe all demo data | `docker compose down -v` (deletes the data volumes), then repeat 5.2 |

## 6. A guided walk-through (about 20 minutes)

Do the steps in order; each one uses what the previous one created.

1. **Owner, dashboard.** Sign in at the staff address. Look at the home screen: orders today, pending work, low stock, receivables.
2. **Check master data.** **master / products**: open a product and its units (piece, case of 24). **master / price-lists**: open a list and a price.
3. **Retailer orders.** In a second browser window (phone size, use Chrome's device toolbar) open the portal, ask for a code, read it from the SMS log, sign in. Browse, add to cart, check out. Switch language to **Bangla** to show it.
4. **Approve.** Back as Owner, **orders**: open the new order. If it is on hold (for example a possible duplicate), approve it. Show the status history.
5. **Pick and pack.** **pick-tasks**: open the task, start it, record picks. Try a short pick on one line to show the discrepancy and the released stock.
6. **Dispatch.** **trips / new**: plan a trip with the packed order, assign the driver, dispatch.
7. **Deliver, offline.** In a third window sign in at `/delivery` as the driver. Open the trip and a stop. In Chrome dev tools switch the network to **Offline**, confirm the delivery, then switch it back **Online**: the action syncs by itself.
8. **Money.** Owner, **receivables / balances**: the retailer now owes the invoice. **payments**: record a payment (or have the driver record a cash collection and verify it as the accountant). The balance falls; open the **statement**.
9. **Control.** **audit-log**, **discrepancies**, **exports** (export orders to CSV).
10. **Portal again.** The shop owner sees the order delivered, the invoice, the balance and the statement.

## 7. Limits to state honestly to a client

* Runs on a laptop only: **no staging or production environment** exists yet.
* **Not load tested**, **not penetration tested**, no CI or scanning yet. The go/no-go checklist currently says **NO-GO** for a paying customer.
* SMS and e-mail go to fake inboxes; real providers are not connected.
* No PDF invoice or PDF statement; no product images; exports have no filters.
* Real-device and screen-reader checks are written but **not yet executed**.
* A few security hardening decisions are open (stronger password rule, shorter sessions, session list, Owner two-factor); see the ASVS review.

## 8. Where to find more

| Need | Document |
|---|---|
| Every API operation | Internal API reference (`18_Internal_API_Reference.pdf`) |
| Rules of the API (errors, retries, paging) | API design |
| Short laptop demo script | Local demo guide (`local-demo-guide.pdf`) |
| What is done and not done | `PROGRESS.md` and `RESUME.md` |
| Security status | Security review, ASVS Level 2 |
| Launch readiness | Go/no-go checklist |
| Commands to build and test | `RESUME.md`, section "Commands" |
