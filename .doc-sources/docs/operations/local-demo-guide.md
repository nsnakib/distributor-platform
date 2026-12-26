| | |
|---|---|
| **Status** | Draft: written from the repository configuration; the full stack has not been started by hand end to end for this guide |
| **Audience** | The person who runs the demo on a laptop and shows it to a client |
| **Owner** | Backend lead |
| **Last updated** | 2026-12-22 |

# Local demo guide: run the app on your laptop and show it to a client

This runs the whole system on one laptop: database, backend, the staff web app, the delivery app and the retailer portal. It is a **demo**, not a deployment: everything uses local, throw-away passwords and fake SMS and e-mail sinks. Nothing leaves the laptop.

Allow 30 minutes the first time (downloads), 5 minutes afterwards. **Do a full dry run the day before the client meeting.**

## 1. What you need installed

| Tool | Check with | Notes |
|---|---|---|
| Docker (with `docker compose`) | `docker compose version` | Runs Postgres 18, Mailpit, the SMS sink and a fake S3 |
| Java 25 | `ls $HOME/.local/jdks/jdk-25.0.5.1+2` | The project uses this JDK; do not use the system Java |
| Node 24 and pnpm | `source ~/.nvm/nvm.sh; nvm use 24; pnpm -v` | |
| Google Chrome | | Best for the demo; the delivery app is a PWA |

Free ports: 55432 (Postgres), 8025 and 1025 (Mailpit), 8081 (SMS sink), 9090 (fake S3), 8080 (backend), 5173 (staff app), 5174 (retailer portal). Your machine also runs other containers (MySQL, Oracle): they do not conflict unless they use these ports.

Use **four terminal windows**. Keep them open during the demo.

## 2. Start it (terminal 1: database and sinks)

```bash
cd "/home/bjit/WorkSpace/Learning Project"
docker compose up -d
docker compose run --rm flyway migrate
```

* The first command starts Postgres (port 55432, set in `.env`), Mailpit, the SMS sink and the fake S3. Your old data volume is reused, so earlier demo data is still there.
* The second command applies the database migrations (V1 to V22). It is safe to repeat: it does nothing when the database is current.
* Check: `docker compose ps` shows `postgres` as `healthy`.

## 3. Start the backend (terminal 2)

```bash
cd "/home/bjit/WorkSpace/Learning Project/backend"
export JAVA_HOME=$HOME/.local/jdks/jdk-25.0.5.1+2
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun
```

* The first run compiles and takes a few minutes. Wait until the log says the application has **started** and lists the demo logins ("DEV tenant: demo ... owner ... driver OTP ... retailer OTP ...").
* The `local` profile creates the demo tenant if it does not exist yet, and uses local keys and sinks.
* Check, from any terminal:

```bash
curl -H "Host: demo.app.localhost" http://localhost:8080/api/v1/meta/version
```

You should get a small JSON answer with the version.

**Optional, a richer demo tenant.** To also create sample tenants with ten products, prices, twenty retailers and opening stock, start the backend like this instead (3 tenants):

```bash
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun --args='--app.dev-seed.synthetic-tenants=3'
```

They are reached at `http://synthetic-001.app.localhost:5173` and sign in as `owner@synthetic-001.local` / `synthetic-owner-password`. They have **no driver and no portal user**: see section 7.

## 4. Start the web apps (terminals 3 and 4)

Terminal 3, the staff app and delivery app:

```bash
source ~/.nvm/nvm.sh; nvm use 24
cd "/home/bjit/WorkSpace/Learning Project/frontend"
pnpm install --frozen-lockfile        # first time only
pnpm --filter @distributor/distributor-web dev
```

Terminal 4, the retailer portal:

```bash
source ~/.nvm/nvm.sh; nvm use 24
cd "/home/bjit/WorkSpace/Learning Project/frontend"
pnpm --filter @distributor/retailer-portal dev
```

Both proxy `/api` to the backend on port 8080.

## 5. Addresses and logins

Each company (tenant) has its own address. The demo company is called `demo`. Names ending in `.localhost` resolve to your own machine in Chrome, so nothing needs configuring.

| What | Address | Login |
|---|---|---|
| Staff app (office and warehouse) | http://demo.app.localhost:5173 | `owner@demo.local` / `demo-owner-password` |
| Delivery app (phone view of the same app) | http://demo.app.localhost:5173/delivery | Driver signs in with phone `+8801711000001`, then the code (below) |
| Retailer portal | http://demo.shop.localhost:5174 | Phone `+8801711000002`, then the code (below) |
| Fake e-mail inbox | http://localhost:8025 | No login. Invitations and reset links arrive here |
| Fake SMS log | `docker logs -f distributor-sms-sink-1` | Login codes and SMS links appear here |

**Phone login codes.** Retailers and drivers sign in with their phone number and a one-time code that would normally arrive by SMS. In the demo, open the SMS log in a spare terminal (`docker logs -f distributor-sms-sink-1`), press "send code" in the app, and read the 6-digit code from the log. Tip: show the client that the code "arrives" on a phone-sized window, then read it from the log.

## 6. The demo tenant starts almost empty

The `demo` tenant has: the Owner, one driver, one warehouse (WH1), one route (R1), one retailer (Demo Shop) with a portal login. It has **no products, prices or stock**. Before a client sees it, add some:

1. Sign in as the Owner on the staff app.
2. Open **master / imports** (`/master/imports`). Download the CSV templates, fill in a few rows, upload in this order: categories, products, price lists, then stock (**stock / opening-import**, which needs the warehouse). Each file is all-or-nothing: an error report tells you the row and column of any mistake.
3. Alternatively create a few products by hand under **master / products / new** and add a price list under **master / price-lists**.
4. Check **stock** shows quantities for WH1.

If you want ready-made data with no typing, use the optional synthetic tenants in section 3 for the office-side demo.

## 7. A 20-minute demo script

Say the business story first: *a distributor takes orders from shops, picks and ships them, collects the money, and always knows who owes what.*

| Step | Who and where | What to do | What to point out |
|---|---|---|---|
| 1. Dashboard | Owner, staff app home | Open the home screen | Today's orders, stock alerts, receivables at a glance |
| 2. Master data | Owner, **master / products** and **price-lists** | Open a product and a price list | Cases and pieces, tax-inclusive prices, per-retailer price lists, discount rules |
| 3. Retailer orders | Retailer, portal, phone-sized browser window | Sign in with the phone code, browse, add to cart, check out | Light and fast (works on slow 3G), installable like an app, **switch the language to Bangla** |
| 4. Approval | Owner, **orders** | Open the new order, accept it (or approve if it is held) | Order states, "possible duplicate" hold, audit trail |
| 5. Picking | Warehouse, **pick-tasks** | Open the pick task, record picks (try a short pick) | Stock is reserved on accept and released on a short pick; a discrepancy is opened |
| 6. Dispatch | Owner, **trips / new** | Plan a trip with the order, dispatch it | Dispatch writes the stock ledger; an SMS to the shop is queued if enabled in settings |
| 7. Delivery | Driver, delivery app (phone login), `/delivery` | Open the trip, confirm the delivery, try a partial delivery | Big buttons, works **offline**: switch the network off in Chrome dev tools, confirm, switch it back on and watch it sync |
| 8. Money | Owner, **receivables / balances** and **payments** | Open the retailer's balance, record or verify a payment | The invoice posts on delivery; payments are verified by a second person; the statement closes at zero |
| 9. Control | Owner, **audit-log**, **discrepancies**, **exports** | Show the audit log and export a CSV | Everything is audited; reconciliation of stock against the ledger |
| 10. Portal again | Retailer | Open **orders**, **account**, **statement** | The shopkeeper sees the same order delivered and the balance |

Delivery phone login (step 7) needs a driver. The demo tenant has one. The synthetic tenants do not: invite one with **settings / users** (an invitation e-mail appears in Mailpit, an SMS link in the SMS log).

## 8. Things not to show or promise

Say these before the client asks. All are in the project tracker:

* It is **not deployed**: it runs on this laptop. No staging or production environment exists yet.
* It has **not been load tested**, and the external security test has **not** been done.
* The **invoice document** (PDF) and the **PDF statement** are not built; statements are on screen and as exports.
* Portal checkout has no delivery-date field; portal notifications cannot be marked read.
* Real SMS and e-mail providers are not connected; you are seeing fake sinks.
* The demo `TRIAL` plan limits the company to one warehouse, five staff users and 100 retailers: do not try to add a second warehouse in the demo tenant (it will answer "plan limit reached").
* The retailer portal and the delivery app have not been tried on a range of real phones.

## 9. Resetting and stopping

| Goal | How |
|---|---|
| Stop the web apps and backend | `Ctrl+C` in terminals 2, 3 and 4 |
| Stop the database and sinks, keep data | `docker compose stop` (in the project folder) |
| Reset to a clean demo (**deletes all demo data**) | `docker compose down -v`, then section 2 again. This removes the data volumes: only do it when you want a blank start |
| Open a database prompt | `docker compose exec postgres psql -U postgres -d distributor` |

## 10. Troubleshooting

| Symptom | Likely cause and fix |
|---|---|
| Backend stops with "Connection to localhost:55432 refused" | The database is not running: `docker compose up -d`, wait for `healthy`, start the backend again |
| Backend stops with "Could not resolve placeholder 'DB_URL'" | You forgot `SPRING_PROFILES_ACTIVE=local`. The default profile has no database defaults on purpose |
| Backend starts, but the browser shows "Tenant not found" | Use the full address `http://demo.app.localhost:5173`, not `localhost:5173` |
| `demo.app.localhost` does not open | Use Chrome or Firefox. If your system does not resolve `*.localhost`, add `127.0.0.1 demo.app.localhost demo.shop.localhost` to `/etc/hosts` (needs administrator rights: ask first) |
| "Port 5173 is already in use" | Another copy of the dev server is running: find it with `ss -ltnp | grep 5173` and stop **your own** earlier run |
| Phone code never arrives | It never "arrives": read it from `docker logs -f distributor-sms-sink-1` |
| Lists are empty after sign-in | The demo tenant has no products yet: section 6 |
| Many failed sign-ins lock the login for a while | The login rate limit is in memory: restart the backend to clear it |
| Changes to the API contract are not visible in the apps | `pnpm generate` in `frontend/`, restart the dev servers |

## 11. Before the meeting: checklist

- [ ] Dry run of sections 2 to 4 on the same laptop, on the same day, with the same network setup
- [ ] Demo tenant has products, prices and stock (section 6) and one order ready at each stage
- [ ] Chrome windows prepared: Owner (desktop size), Retailer (phone size, use dev tools device mode), Driver (phone size)
- [ ] SMS log terminal and Mailpit tab open and ready
- [ ] Laptop charged, notifications off, no personal tabs visible
- [ ] You know the limits in section 8 and have said them first

## 12. Demo video: versions A, B and C

A captioned screen recording (text bar at the bottom of the screen, no voice-over) can be shown to a client who cannot attend a live demo. It is recorded by a script that drives the real app, so it can be re-recorded after any change. The three versions build on each other: each one contains everything in the one before it.

| Version | Length | Best for | Status (2026-12-23) |
|---|---|---|---|
| **A. Core flow** | 6 to 8 minutes | First meeting, introduction, sales call | **Recorded 2026-12-23**: `demo-video/output/product-tour.mp4` (7 min 33 s, 1440x810). Frames from every chapter were checked; the whole file was not played end to end in a media player and the Bangla text was not reviewed |
| **B. Core flow plus setup** | 10 to 12 minutes | A client who asks "how do we get our own data in and control stock?" | Not recorded as a separate video: use chapters 1 to 9 of version C (`demo-video/version-c/chapters/`), or ask for a joined cut |
| **C. Everything** | 28 minutes (planned 12 to 18) | Detailed evaluation; sending to a client's team to watch alone | **Recorded 2026-12-23**: `demo-video/version-c/product-tour-complete.mp4`. Contact sheets of all 13 chapters and 12 frames of the joined file were checked; it was not played end to end, and the recording agents were interrupted before their final reports, so some details may differ from the plan |

### 12.1 Chapters in each version

| # | Chapter | What the client sees | A | B | C |
|---|---|---|---|---|---|
| 1 | Overview and dashboard | Owner home screen, English and Bangla, notification bell | yes | yes | yes |
| 2 | Company setup and people | Settings, users, invitations (e-mail arrives in the mail inbox), roles, warehouses, routes | | | yes |
| 3 | Master data | Categories, products with units (piece and case), price lists, discount schemes, retailers (credit limit, block), CSV import with an error report | | yes | yes |
| 4 | Stock and warehouse | Balances, goods receipt, ledger, adjustment with second-person approval, cycle count | | yes | yes |
| 5 | Retailer portal | Phone login, catalogue, cart, order, orders, reorder, account, statement, invoices, payment, return, Bangla | core part | yes | yes |
| 6 | Orders in the office | New order, orders on hold and the approver's decision, reject and cancel, status history | core part | yes | yes |
| 7 | Warehouse picking | Pick queue, short pick, discrepancy raised and resolved | core part | yes | yes |
| 8 | Dispatch and delivery | Plan and dispatch a trip, delivery app on a phone, partial delivery, failed stop, return at the door, **offline then automatic sync**, trip check-in, reschedule | core part | yes | yes |
| 9 | Returns | Return request, approval by a second person, stock back, credit note in the balance | | yes | yes |
| 10 | Money | Record a payment, cash collected by the driver and verified by a second person, balance adjustment with approval, statement | core part | core part | yes |
| 11 | Control and reports | Audit log, CSV exports, dashboard after the flow | glimpse | yes | yes |
| 12 | Closing card | "Local demo on test data. Not yet deployed; load and security testing still to do." | yes | yes | yes |

"Core part" means the main path only, without the extras listed in that row. In version A, chapters 2, 3, 4 and 9 are left out.

### 12.2 Which version to use

| Situation | Use |
|---|---|
| Introduction or first call | A |
| The client asks how their own products, prices and retailers get in, or how stock is controlled | B, or A plus a short live demo of chapters 3 and 4 |
| The client's team will evaluate alone, or wants to see approvals, returns and controls | C |
| Live meeting on your laptop | The video is optional: use sections 6 and 7 of this guide |

### 12.3 What the video does not show

* There is **no voice-over**: a text file of all captions (`demo-video/captions.txt`) is produced so you can narrate it or translate it.
* The platform console (the operator's tool for creating companies) has no screens yet, so it is not shown.
* Everything is test data on a laptop. Real SMS and e-mail providers are not connected, and the app is not deployed. The closing card says so; do not remove it.

### 12.4 Where the files are and how to make them again

| Item | Location |
|---|---|
| Recording scripts, captions and notes | `demo-video/` (`README.md` explains each step) |
| Demo data for the recording | `demo-video/seed_demo_data.py` (works once on a fresh demo company) |
| Finished videos | `demo-video/output/product-tour.mp4` (and `.webm`) and one file per chapter in `demo-video/output/chapters/`; `demo-video/captions.txt` has every caption |

To record again: start the stack (sections 2 to 4), seed the data once, then run the recording script as described in `demo-video/README.md`. Each run creates new orders, so it can be repeated. To make version B or C, add the chapters from the table; the chapter scripts are separate, so one chapter that fails does not stop the others.

### 12.5 What version A actually contains, and what it leaves out

Recorded chapters: intro card, overview (login, dashboard, English and Bangla, notification bell, setup checklist), retailer portal on a phone (SMS-code login, catalogue, cart, two orders, account), office orders (including a held order approved), warehouse picking with a deliberate short pick and the discrepancy list, dispatch and delivery (plan and dispatch a trip, delivery app on a phone, cash collection, an offline delivery that syncs), money (cash verified, a bank transfer recorded, statement, audit log, the shop's own view), and the closing card.

Not in version A, even though the system has them: partial delivery and failed stops, returns at the door, trip check-in and rescheduling, resolving a discrepancy, the dispatch SMS, exports, master data, stock adjustments, users and invitations.

Notes from the recording that you should know before showing it:

* The balances in the video are cumulative because earlier test takes left orders and payments in the demo company (for example "You owe BDT 18,468"). For a clean take, start with a fresh demo company and seed again.
* Phone login codes are limited to 3 per phone per 15 minutes and 10 per day. A full take needs two codes (shop and driver), so do not re-record many times in a row.
* The portal's "Order placed" page says "Under review" even when the order was accepted automatically; the orders list then says "Confirmed". Do not point at that page.
* A possible layout problem was seen in the portal at a very narrow phone width (right side clipped on Home and Orders). It was not confirmed in a normal browser. The video renders the portal at a slightly wider layout. This should be checked on a real phone.

### 12.6 Version C: what to know before showing it

* **Length:** 28 minutes, longer than planned. The chapters are separate files in `demo-video/version-c/chapters/`: show only the ones that fit the client (for example chapters 3 and 4 for "how do we get our data in and control stock").
* **Polish issues:** names left over from test takes are visible in some screens (users called "Flow1 ...", several rows for the same invited storekeeper, payment references like "TRX-FLOW1-..."); a few moments show a blank loading page while a caption is on screen; dashboard numbers include the activity of the recording takes. None of this is faked data: it is what the test takes left behind.
* **Contents (from the captions):** setup and invitations, master data with discount rules and CSV import with an error report, stock with adjustments and cycle counts, the full retailer portal including reorder, payments and returns, held, rejected and cancelled orders, picking with a short pick and resolving the discrepancy, dispatch with SMS, partial and failed deliveries, offline sync, check-in and reschedule, returns with credit notes, payments with second-person checks and balance adjustments, audit log, export and dashboard.
* **Not verified:** the whole file was not played end to end; the Bangla text was not reviewed; the recording agents were interrupted before reporting, so which planned scenes were dropped is known only from the captions.
* **No sound:** as with version A, narrate it yourself using the caption text files.
