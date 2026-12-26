| | |
|---|---|
| **Status** | Draft. No pilot tenant exists; nothing here has been run against a real cell. Written from the OpenAPI contract and the backend code |
| **Owner** | Onboarding owner (to be named; product owner until then) with the platform engineer |
| **Version** | 0.1 |
| **Last updated** | 2026-12-22 |

# Pilot Tenant Onboarding Runbook

Pilot: design partner plus one or two more distributors, weeks 21 to 28 of the plan (milestone M5). Prerequisite: gate G4 is a "go" ([go / no-go checklist](go-no-go-checklist.md)) for the production cell, or the pilot runs on a staging cell that is explicitly labelled as such to the customer.

Related: [Production cell runbook](production-cell-runbook.md) · [Runbooks](runbooks.md) · [On-call](on-call.md) · API contract `backend/src/main/resources/openapi/api-v1.yaml`

## 0. Roles and inputs

| Role | Person | Does |
|---|---|---|
| Onboarding owner | | Runs this runbook, owns the customer relationship during hypercare |
| Platform admin | | Creates the tenant on the console (TOTP holder, two people know the break-glass path) |
| Tenant Owner (customer) | | Accepts the invitation, performs or approves data entry |
| Support engineer | | Answers the customer during hypercare |
| On-call | | Per the [rota](on-call.md) |

Collect before day 0 (customer data intake sheet, to be created from the import templates):

| Input | Source | Notes |
|---|---|---|
| Legal business name, subdomain (slug), country, time zone, currency | customer | slug: `^[a-z][a-z0-9-]{2,30}$`, not reserved; fixed forever; currency is immutable after creation |
| Language (`en` or `bn`) | customer | tenant default locale |
| Owner name and e-mail | customer | the first Owner is invited by e-mail |
| Plan | commercial | `TRIAL` (5 staff users, 1 warehouse, 100 retailers) is too small for a pilot: use `STANDARD` (50 users, 10 warehouses, 5,000 retailers) unless a larger plan is agreed (limits in `common/tenant/PlanLimits.java`) |
| Warehouses, routes, product catalogue, units, price lists, retailers, staff list with roles, opening stock, opening balances | customer files | map to the CSV import templates (section 3) |
| Cut-over date and time for opening balances | customer | stock and balances are counted at one moment; set the go-live date to that day |
| SMS sender approval and daily cap | product owner | retailer OTP and dispatch SMS spend |

## 1. Create the tenant (platform console API)

Console host: `https://<console_host>` (platform admin only). Replace `$API` below with `https://<console_host>/api/v1`.

1. Sign in as a platform admin (password and TOTP; separate token, audience and signing keys):
   ```bash
   curl -sS -X POST "$API/platform/auth/login" -H 'Content-Type: application/json' \
     -d '{"email":"<admin e-mail>","password":"<password>","totp":"<6 digits>"}'
   # 200 {"accessToken":"...","expiresIn":...}
   ```
   Account locks after repeated failures (423); the platform login limit is 10 attempts per 15 minutes per account.
2. Create the tenant. `Idempotency-Key` is a UUID you generate and **record** (a retry with the same body returns the same tenant; the same key with a changed body returns 422 `IDEMPOTENCY_KEY_REUSED`):
   ```bash
   curl -sS -X POST "$API/platform/tenants" -H "Authorization: Bearer $TOKEN" \
     -H "Idempotency-Key: $(uuidgen)" -H 'Content-Type: application/json' -d '{
       "slug": "acme-foods", "name": "Acme Foods Ltd", "country": "BD", "timeZone": "Asia/Dhaka",
       "currency": "BDT", "locale": "en", "plan": "STANDARD",
       "ownerEmail": "owner@acme.example", "ownerName": "Full Name" }'
   # 202, status PROVISIONING until the Owner accepts the invitation
   ```
   `409` means the slug is taken; `400` lists invalid fields (unknown time zone, currency, country, reserved slug).
3. Verify: `GET $API/platform/tenants/{id}` shows `status`, `cell`, `region`. The staff host is `https://<slug>.<staff_domain>`, the shop host `https://<slug>.<portal_domain>`. DNS and certificate cover them by wildcard (production cell runbook step 1); open both in a browser and confirm TLS is valid.
4. Tell the Owner to open the invitation e-mail. Check the mail was sent (`core.notifications`, `core.outbox_events` for this tenant, or the mail provider log). If it is not delivered after 15 minutes see [runbook 4](runbooks.md#4-sms--e-mail-provider-failure-failover); the platform cannot resend it from the API today (no such console endpoint in the contract), so a failed invitation needs a platform engineer and a reviewed script.
5. The Owner accepts the invitation (`POST /auth/invitations/preview` then `/auth/invitations/accept` from the web app: sets the name and a password of at least 10 characters), which signs them in. The tenant becomes usable. Record the date.

Evidence to keep: tenant id, slug, idempotency key, creation time, who created it, screenshot of the console status.

## 2. Configure the tenant

Everything below is done by the Owner in the web app, or by the onboarding owner with the Owner present. Equivalent API routes are listed for scripting and for support.

| Step | Where (web app / API) | Notes |
|---|---|---|
| Settings | `GET/PATCH /tenant-settings` | name, time zone check, `pricesIncludeTax`, manual discount cap, credit check on/off, return window, SMS on dispatch, SMS daily cap, order/invoice number prefixes, fiscal-year start. Currency cannot change |
| Tax rates | `POST /tax-rates` | one per tax category used by the catalogue |
| Warehouses | `POST /warehouses` | a route points at a warehouse; plan limit applies |
| Staff and roles | `POST /invitations` (`loginMethod` `EMAIL_PASSWORD` with e-mail, or `PHONE_OTP` with E.164 phone; `roles` from OWNER, SALES_REP, ORDER_APPROVER, WAREHOUSE_STAFF, WAREHOUSE_MANAGER, DELIVERY_STAFF, ACCOUNTANT) | one person can hold several roles; warehouse staff and drivers get warehouse scopes (`PUT /users/{id}/warehouses`); sales reps get routes (`PUT /routes/{id}/assignments`). Keep at least two Owners if the customer can, because separation of duties blocks self-approval (BR-030) |
| Order approvers | add role `ORDER_APPROVER` (add-on) | needed when orders go ON_HOLD and the Owner also creates orders |
| Language | per user | `en` or `bn` |

## 3. Data import (CSV, all or nothing per file)

Download the templates: `GET /imports/templates/{type}` for `categories`, `products`, `routes`, `retailers`, `price-lists`, `opening-stock`, `opening-balances`. Upload with `POST /imports/{type}` (multipart `file`, plus `warehouseId` for opening stock; `Idempotency-Key` header required; maximum 10 MB; UTF-8). Each job is validated and applied in one transaction: **if any row is invalid nothing is applied** and an error report CSV (row, column, code, message) is available at `GET /imports/{id}/error-report`.

Order (each depends on the previous):

| # | Type | Depends on | Check after |
|---|---|---|---|
| 1 | `categories` | none (parent by `parent_code`) | category tree in the catalogue page |
| 2 | `products` | categories, tax categories, units | product count; `GET /products/{id}` shows units (add pack units such as CASE with `POST /products/{id}/units`) |
| 3 | `routes` | warehouses (by `warehouse_code`) | route list with visit weekdays |
| 4 | `retailers` | routes (by `route_code`) | retailer count against the customer's list; phone numbers normalised to E.164 |
| 5 | `price-lists` | products and units (`sku`, `unit_name`, `price_minor` in minor units) | open a retailer's price in the order screen; set the default list and each retailer's list/credit (`PUT /retailers/{id}/credit`) |
| 6 | `opening-stock` | products, warehouse | stock overview; the ledger shows `OPENING_BALANCE` movements |
| 7 | `opening-balances` | retailers | each retailer's receivable balance and statement start |

Status values: `QUEUED`, `VALIDATING`, `COMPLETED`, `FAILED`, `CANCELLED`. Stuck jobs: [runbook 9](runbooks.md#9-export--import-stuck). Opening imports are allowed **only before the go-live date**; after it the date closes them.

Dry run first: import the customer's files on a staging cell with the same module, fix the files, then repeat on production. Keep every uploaded file and its job id.

Reconciliation checks after the imports (customer signs the figures): product count, retailer count, stock value, total receivables against the customer's trial balance.

## 4. Retailer access (portal) and invitations

1. Retailers are imported by phone number. A retailer's shop user is invited by phone: `POST /retailers/{id}/users` with `{"name": "...", "phone": "..."}`; an SMS link goes to the retailer. The retailer then signs in on `https://<slug>.<portal_domain>` with phone + SMS code (ADR 0015). Invite a first batch of 5 to 10 friendly retailers, not all at once (SMS cost, support load).
2. Each invitation and code is an SMS: check `smsDailyCap` and the provider balance first; confirm the SMS gateway and fallback work ([runbook 4](runbooks.md#4-sms--e-mail-provider-failure-failover)).
3. Sales reps keep entering orders on behalf of retailers who do not use the portal.
4. Confirm for one retailer: catalogue shows their own prices, availability hint (never quantities), cart, order, balance and statement (only if `portalShowBalance`).

## 5. Go-live checklist (`/onboarding`)

`GET /onboarding` returns the checklist and `POST /onboarding/go-live` (permission `settings.manage`, body optional `{"goLiveDate": "YYYY-MM-DD"}`, defaults to today in the tenant time zone) sets the go-live date. It refuses until every **required** step is done, and the date closes the opening imports.

| Step key | Required | Done when |
|---|---|---|
| WAREHOUSE | yes | at least one active warehouse |
| PRODUCTS | yes | at least one active product |
| PRICE_LIST | yes | at least one active price list |
| ROUTES | yes | at least one active route |
| RETAILERS | yes | at least one active retailer |
| TEAM | no | at least one active or invited user besides the Owner |
| OPENING_STOCK | no | opening-balance stock movements exist |
| OPENING_BALANCES | no | opening-balance receivable entries exist |

Extra pilot checks before pressing go-live (the system does not enforce these):

| # | Check | Owner | Done |
|---|---|---|---|
| 1 | Opening stock and balances reconciled and signed by the customer | onboarding owner | |
| 2 | One full order-to-cash rehearsal on the tenant: order, approve, pick, pack, trip, dispatch, deliver (online and offline), invoice, payment, statement; then cancel or reverse with a test document set agreed with the customer | onboarding owner + customer | |
| 3 | Drivers' phones: delivery PWA installed, offline trip tested with airplane mode, sync succeeds | support engineer | |
| 4 | Warehouse tablets: picking tested | support engineer | |
| 5 | Roles verified: each user logs in and sees only what they should (sales rep scopes, warehouse scope) | onboarding owner | |
| 6 | Numbering prefixes and tax settings confirmed against the customer's documents | Owner | |
| 7 | SMS daily cap and provider balance confirmed; e-mail delivery to the Owner tested | platform engineer | |
| 8 | Monitoring: tenant traffic visible in logs, alerts routed; on-call told the tenant is going live | platform engineer | |
| 9 | Customer contacts and escalation path (phone) given to support and on-call | onboarding owner | |
| 10 | Backups: PITR active on the cell, last restore drill date known | platform engineer | |
| 11 | Go-live date and time agreed; announcement to staff and retailers drafted | customer | |
| 12 | Support hours and the hypercare plan (section 6) agreed in writing | product owner | |

Press go-live: `POST /onboarding/go-live`. The response is the updated checklist with `live: true` from that date. Record the date and who did it (the action is audited).

## 6. Hypercare (first 4 weeks)

| Period | Cadence |
|---|---|
| Day 0 to 3 | Onboarding owner or support engineer on call with the customer all business hours; daily 15-minute stand-up with the Owner; review of the dashboards twice a day |
| Week 1 | Daily check of: error rate and latency for this tenant (logs, since metrics have no tenant label), reconciliation result of the 03:00 UTC job, outbox dead letters, SMS spend, sync results of drivers (pending deliveries on past trips), import/export problems, support tickets |
| Weeks 2 to 4 | Three check-ins a week; weekly review of tickets, feature requests and the error budget; weekly summary to the product owner |
| End of week 4 | Hypercare exit review: no open SEV1/SEV2, reconciliation clean for 14 days, customer satisfaction check, decision to move to normal support; sign-off below |

Daily health queries (as `migrator` with the tenant id; see [runbooks](runbooks.md#0-conventions)):
```sql
-- discrepancies still open for the tenant
SELECT discrepancy_type, count(*) FROM core.discrepancies WHERE tenant_id = '<tenant-id>' AND status = 'OPEN' GROUP BY 1;
-- orders stuck on hold or accepted for over a day
SELECT status, count(*) FROM core.orders WHERE tenant_id = '<tenant-id>' AND status IN ('ON_HOLD','ACCEPTED') AND created_at < now() - interval '1 day' GROUP BY 1;
-- undelivered deliveries on old trips
SELECT count(*) FROM core.deliveries d JOIN core.delivery_trips t ON t.tenant_id = d.tenant_id AND t.id = d.trip_id
 WHERE d.tenant_id = '<tenant-id>' AND d.status = 'PENDING' AND t.status = 'DISPATCHED' AND t.trip_date < current_date;
```

Customer-facing support promise during the pilot (to be agreed): response times by severity as in [on-call.md](on-call.md#3-severity-levels).

## 7. Rollback and exit paths

| Situation | Action |
|---|---|
| Import data wrong before go-live | Imports cannot be undone (no delete). Before go-live on a **non-production** tenant, the platform can purge the tenant (`core.purge_tenant`, `database/tests/99_purge_tenant.sql`) and the tenant is recreated; on production, a purge is a reviewed destructive script run by two engineers with a backup point taken first and the customer's written consent. Prefer correcting with new imports or adjustments |
| Wrong opening stock or balances after go-live | Compensating entries only: stock adjustment with approval, receivable adjustment with Owner approval; never edit ledgers |
| Go-live must be postponed | `goLiveDate` can be set once (the response is `ALREADY_LIVE` afterwards); if the date was set too early, the platform engineer corrects `tenant_settings.go_live_date` with a reviewed script and the audit note; until then opening imports stay closed from that date, so plan any further opening import before pressing go-live |
| Serious defect in the product during the pilot | Follow the [runbooks](runbooks.md); the tenant can be suspended (`status` SUSPENDED, set by a platform engineer with a reviewed SQL change because the API has no suspend endpoint): every request of that tenant is then refused with 403 `TENANT_SUSPENDED`, reads included (the customer is told first) |
| Customer withdraws | Export their data (export type `TENANT_DATA` exists in the schema; confirm the route exists in the contract before promising it), agree retention and deletion, close the tenant (`CLOSED`), then purge after the agreed period; record all steps |
| Cell incident affecting the pilot | [On-call](on-call.md) and the [production cell runbook](production-cell-runbook.md) disaster-recovery table; single-tenant restore is the preferred repair path |

Not verified: the tenant data export route (the schema has `TENANT_DATA`, the contract lists only orders, stock-balances and receivables exports), and the exact audit entry for `go-live`. Check these on staging before relying on them.

## 8. Sign-off per pilot tenant (copy this table for each tenant)

| Item | Value |
|---|---|
| Tenant slug / id | |
| Plan | |
| Created on / by | not yet executed |
| Imports completed (types, job ids) | not yet executed |
| Reconciliation signed by customer | not yet executed |
| Go-live date / pressed by | not yet executed |
| Hypercare exit date | not yet executed |
| Open issues at exit | |
| Onboarding owner / customer Owner / product owner | |
