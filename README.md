# Distributor Operations Management Platform

A multi-tenant SaaS for product distributors. It covers taking orders from shops, picking them in the warehouse, delivering them (even offline) and collecting the money, and the distributor always knows its stock and who owes what. Shops (retailers) order through a light, phone-first portal.

> **Status (2026-12):** Sprints 0 to 8 are built and verified. Sprint 9 (hardening and launch) is built as far as possible without real infrastructure. The backend has 126 tests, and the frontend has 1,190 unit tests plus 17 Playwright tests, all green.
>
> It runs on a laptop but is **not deployed** anywhere yet. Load testing, the restore drill and the external pen test are **not yet executed**, and the go/no-go checklist currently says **NO-GO**. Details: [PROGRESS.md](PROGRESS.md).

---

## Contents

1. [Start here](#1-start-here)
2. [What the system does](#2-what-the-system-does)
3. [Feature list](#3-feature-list)
4. [Run the full project on your computer](#4-run-the-full-project-on-your-computer)
5. [Run only the backend](#5-run-only-the-backend)
6. [Run only the frontend](#6-run-only-the-frontend)
7. [Addresses and demo logins](#7-addresses-and-demo-logins)
8. [Add demo data](#8-add-demo-data)
9. [Tests and checks](#9-tests-and-checks)
10. [Build for production](#10-build-for-production)
11. [Stop, reset and clean up](#11-stop-reset-and-clean-up)
12. [Troubleshooting](#12-troubleshooting)
13. [Demo videos](#13-demo-videos)
14. [All documents](#14-all-documents)
15. [Repository layout](#15-repository-layout)
16. [Known limits](#16-known-limits)
17. [Contributing](#17-contributing)

---

## 1. Start here

| If you want to… | Go to |
|---|---|
| Run it on your laptop now | [Section 4](#4-run-the-full-project-on-your-computer) |
| See every feature and its status | [Platform tutorial (PDF)](docs/operations/platform-tutorial.pdf) or [section 3](#3-feature-list) |
| Show it to a client (with a 20-minute script) | [Local demo guide (PDF)](docs/operations/local-demo-guide.pdf) |
| Understand the design | [Reading guide (PDF)](docs/start-here.pdf), then [section 14](#14-all-documents) |
| See what is done and what remains | [PROGRESS.md](PROGRESS.md) · [RESUME.md](RESUME.md) |

## 2. What the system does

There are three apps on one backend:

| App | Used by | Device |
|---|---|---|
| **Staff web app** (office and warehouse) | Owner, accountant, warehouse manager and staff, sales reps, order approvers | Desktop browser, tablet |
| **Delivery app** (inside the staff app, at `/delivery`) | Drivers | Phone; installable; **works offline** |
| **Retailer portal** | Shop owners and their staff | Phone; installable; fast on slow networks |

Each distributor company (a **tenant**) has its own address, for example `acme.app.<domain>` for staff and `acme.shop.<domain>` for its shops. Data is kept apart per company in the database through row-level security. English and Bangla are supported.

**Roles**

| Role | Main abilities |
|---|---|
| OWNER | Everything: settings, users, master data, approvals, reports |
| ACCOUNTANT | Record and verify payments, balance adjustments, statements, audit log |
| WAREHOUSE_MANAGER | Stock, receipts, adjustments, picking, trips and dispatch, discrepancies |
| WAREHOUSE_STAFF | Pick tasks |
| DELIVERY_STAFF | Own trips, deliveries, returns at the door, cash collection |
| SALES_REP | Retailers and orders on their own routes |
| ORDER_APPROVER | Approve orders that are on hold (add-on role) |
| RETAILER_USER | Retailer portal only |

Payments, balance adjustments and returns need a **second person** to approve (four-eyes).

**Order life cycle**

```text
DRAFT → (ON_HOLD →) ACCEPTED → PICKING → PACKED → DISPATCHED → DELIVERED
                                                         └→ DELIVERY_FAILED → reschedule → PACKED
Any time before dispatch: REJECTED or CANCELLED
Trips:    PLANNED → DISPATCHED → RETURNED → CLOSED
Payments: PENDING_VERIFICATION → VERIFIED or REJECTED
```

## 3. Feature list

**Built** means it works and has automated tests. **Partial** means it works, with the limit noted. **Not built** means it is designed but not in the product yet.

### 3.1 Companies, users and sign-in

| Feature | Status |
|---|---|
| Own address per company; the tenant comes from the address, never from the request | Built |
| Staff sign-in by e-mail and password, with lockout and password reset by e-mail | Built |
| Staff and retailer sign-in by phone and one-time SMS code, with attempt limits | Built |
| Invite staff by e-mail or SMS link; accept, resend, revoke (expires after 7 days) | Built |
| Roles, per-user warehouse access, deactivate and reactivate (the last Owner is protected) | Built |
| Own profile and language (English or Bangla) | Built |
| Platform console: create a company and invite its first Owner (operator login with TOTP) | Built (API only, no screens) |
| Plan limits: TRIAL 5 users / 1 warehouse / 100 retailers; STANDARD 50 / 10 / 5000; ENTERPRISE unlimited | Built |
| Session list and revoke, Owner two-factor | Not built |

### 3.2 Master data

| Feature | Status |
|---|---|
| Categories (two levels), products, units (piece and case with a factor), archive and restore | Built |
| Tax rates, warehouses, routes, sales reps on routes | Built |
| Retailers: create, edit, block, archive, credit limit, price list | Built |
| Price lists (up to 500 prices per update), discount rules and schemes | Built |
| CSV imports for categories, products, retailers, routes, price lists, opening stock and opening balances. All-or-nothing, with an error report and templates | Built |
| Company settings (tax, ordering rules, portal visibility, SMS options) | Built |

### 3.3 Orders

| Feature | Status |
|---|---|
| Staff create orders; price, discount and tax are calculated by the system | Built |
| On submit, the order is accepted, or held for a possible duplicate, credit limit or discount cap | Built |
| Approve, reject, edit while draft or held, cancel with a reason; full status history | Built |
| Stock reserved on accept, released on cancel or short pick; reschedule after a failed delivery | Built |
| Order list limited to what the user may see (a sales rep sees only their routes) | Built |

### 3.4 Warehouse and stock

| Feature | Status |
|---|---|
| Stock on hand, reserved and available; append-only stock ledger | Built |
| Goods receipt; stock adjustments with approval; cycle counts | Built |
| Pick tasks: assign, start, record picks, short pick (opens a discrepancy), complete | Built |
| Nightly reconciliation of stock against the ledger, with alerts | Built (not yet connected to live monitoring) |

### 3.5 Dispatch, delivery and returns

| Feature | Status |
|---|---|
| Plan a trip from packed orders of one route; dispatch it (all-or-nothing) | Built |
| Optional SMS to each shop when its order is dispatched | Built (off by default) |
| Delivery app: trip, stops, lines; confirm delivered, partly delivered or refused; fail a stop | Built |
| **Offline delivery**: actions queue on the phone and sync later, each exactly once | Built (not yet tried on many real phones) |
| Trip return and check-in; cash and cheque collection by the driver | Built |
| Returns: record, approve or reject, receive (stock back, damaged written off, credit note) | Built |
| Retailer asks for a return in the portal | Built |

### 3.6 Money (receivables)

| Feature | Status |
|---|---|
| Running balance per retailer from an append-only ledger; the invoice posts on delivery | Built |
| Record a payment, or verify a driver's collection (second person); reject with a reason | Built |
| Balance adjustments with approval; opening balances import | Built |
| Statement on screen and as JSON | Built |
| PDF statement and PDF invoice document | Not built |

### 3.7 Retailer portal

| Feature | Status |
|---|---|
| Phone and SMS-code sign-in; installable; Bangla and English | Built |
| Catalogue priced for that shop, categories, stock hint, schemes | Built (no product images yet) |
| Cart with free-goods preview; place order; own orders with timeline; cancel while under review; reorder | Built |
| Account: balance, credit limit, statement, invoices; submit a payment reference | Built |
| Notifications | Partial (view only, cannot mark as read) |
| Choose a delivery date at checkout | Not built |
| Small and fast: 151 KB sign-in and 162 KB catalogue, compressed (limit 170 KB) | Built |

### 3.8 Control, reporting and operations

| Feature | Status |
|---|---|
| Owner dashboard: today's orders, pending work, low stock, receivables | Built |
| Discrepancies list and resolution; audit log of every change | Built |
| In-app and e-mail notifications (approvals, payments to verify, exports ready) | Built |
| CSV exports (orders, stock, receivables), downloadable for 7 days | Built (no filters yet) |
| Onboarding checklist and go-live date | Built |
| Rate limits, safe retries (idempotency keys), security headers, request size limit, graceful shutdown | Built |

---

## 4. Run the full project on your computer

Allow about 30 minutes the first time, for downloads. After that it takes about 5 minutes.

### 4.1 Install these first

| Tool | Version | Check with |
|---|---|---|
| Git | any | `git --version` |
| Docker with Docker Compose | Docker 24+ | `docker compose version` |
| Java JDK | **25** (for example [Eclipse Temurin 25](https://adoptium.net/)) | `java -version` |
| Node.js | **24** or newer | `node -v` |
| pnpm | 10 (comes with Node through Corepack) | `corepack enable` then `pnpm -v` |
| Python 3 (optional, for demo data) | 3.8+ | `python3 --version` |
| Chrome or Firefox | recent | |

- **Linux and macOS** work as written.
- **On Windows**, use WSL 2 (Ubuntu) and run everything inside it.
- If `java -version` doesn't show 25, set `JAVA_HOME` to your JDK 25 folder, for example `export JAVA_HOME=/path/to/jdk-25`.

These ports must be free: **55432** (database), **8080** (backend), **5173** (staff app), **5174** (portal), **8025** and **1025** (fake e-mail), **8081** (fake SMS) and **9090** (fake file store).

### 4.2 Get the code and the settings file

```bash
git clone https://github.com/nsnakib/distributor-platform.git
cd distributor-platform
cp .env.example .env
```

`.env` holds local-only passwords for the Docker services. Don't put real secrets in it, and never commit it (it is in `.gitignore`).

### 4.3 Terminal 1: database and fake services

```bash
docker compose up -d
docker compose run --rm flyway migrate
docker compose ps
```

- The first command starts PostgreSQL 18, Mailpit (fake e-mail), an SMS sink (fake SMS) and S3Mock (fake file store).
- The second command creates the database tables. It is safe to run again.
- Wait until `docker compose ps` shows `postgres` as **healthy**.

### 4.4 Terminal 2: backend (API on port 8080)

```bash
cd backend
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun
```

- The first run downloads dependencies and compiles, which takes a few minutes.
- Wait for the log line saying the application has **started**. It also prints the demo logins.
- `SPRING_PROFILES_ACTIVE=local` is required. It supplies the local database settings and creates the `demo` company.
- To check that it works (from any terminal):

  ```bash
  curl -H "Host: demo.app.localhost" http://localhost:8080/api/v1/meta/version
  ```

  You should get a small JSON answer.

### 4.5 Terminal 3: staff web app and delivery app (port 5173)

```bash
cd frontend
corepack enable          # once per machine
pnpm install             # first time, and after pulling changes
pnpm dev:web
```

### 4.6 Terminal 4: retailer portal (port 5174)

```bash
cd frontend
pnpm dev:portal
```

Both web apps forward `/api` calls to the backend on port 8080.

### 4.7 Open it

Open **http://demo.app.localhost:5173** and sign in as `owner@demo.local` / `demo-owner-password`. For all addresses and logins, see [section 7](#7-addresses-and-demo-logins). To fill the empty demo company with products, see [section 8](#8-add-demo-data).

---

## 5. Run only the backend

Use this when you work on the API or test it with `curl` or Postman.

```bash
docker compose up -d                       # database and fake services
docker compose run --rm flyway migrate     # tables
cd backend
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun
```

- The API is at `http://localhost:8080/api/v1/...`.
- Every request needs a **tenant host**, for example `-H "Host: demo.app.localhost"`.
- Write requests also need an `Origin` header that matches the host. POST requests need an `Idempotency-Key`, and updates need `If-Match` (the ETag).
- The full contract is [backend/src/main/resources/openapi/](backend/src/main/resources/openapi/) (201 operations). The readable version is the [API reference (PDF)](docs/architecture/api-reference.pdf).

**More sample data.** This also creates companies `synthetic-001` to `synthetic-003`, each with 10 products, prices, 20 retailers and opening stock:

```bash
SPRING_PROFILES_ACTIVE=local ./gradlew bootRun --args='--app.dev-seed.synthetic-tenants=3'
```

Sign in at `http://synthetic-001.app.localhost:5173` as `owner@synthetic-001.local` / `synthetic-owner-password`. These companies have no driver and no portal user, so invite them under **Settings, Users**.

**Database prompt:**

```bash
docker compose exec postgres psql -U postgres -d distributor
```

## 6. Run only the frontend

The web apps need the backend for real data, so start [section 5](#5-run-only-the-backend) first.

```bash
cd frontend
corepack enable
pnpm install
pnpm dev:web        # staff + delivery app  → http://demo.app.localhost:5173
pnpm dev:portal     # retailer portal       → http://demo.shop.localhost:5174
```

| Command (in `frontend/`) | What it does |
|---|---|
| `pnpm dev:web` / `pnpm dev:portal` | Start a dev server with live reload |
| `pnpm generate` | Regenerate the typed API client after the contract changes |
| `pnpm typecheck` · `pnpm lint` · `pnpm test` | Type check, lint, unit tests (all apps) |
| `pnpm build` | Production build into `apps/*/dist` |
| `pnpm format` | Format the code with Prettier |

To point the dev servers at a backend on another machine, set `API_PROXY_TARGET`, for example `API_PROXY_TARGET=http://192.168.1.10:8080 pnpm dev:web`.

More detail: [frontend/README.md](frontend/README.md).

---

## 7. Addresses and demo logins

Addresses ending in `.localhost` point to your own computer in Chrome and Firefox, so no setup is needed.

| What | Address | Login |
|---|---|---|
| Staff app (office and warehouse) | http://demo.app.localhost:5173 | `owner@demo.local` / `demo-owner-password` |
| Delivery app (open in a phone-sized window) | http://demo.app.localhost:5173/delivery | Phone `+8801711000001`, then the SMS code |
| Retailer portal (open in a phone-sized window) | http://demo.shop.localhost:5174 | Phone `+8801711000002` (shop "Demo Shop"), then the SMS code |
| Fake e-mail inbox (invitations, password resets) | http://localhost:8025 | none |
| Fake SMS log (login codes) | run `docker logs -f distributor-sms-sink-1` | none |

**Where the SMS code comes from:** no real SMS is sent. Press "send code" in the app, then read the 6-digit code from the SMS log. A phone can request 3 codes per 15 minutes and 10 per day.

These are local demo passwords only. They don't exist in any real environment.

## 8. Add demo data

The `demo` company starts with an Owner, one driver, one warehouse (WH1), one route (R1) and one shop, but **no products, prices or stock**. Use one of these:

- **Quickest:** with the backend and staff app running, run this from the project root. It adds tax, 3 categories, 8 products, a price list, stock and a credit limit for Demo Shop. Run it once only.

  ```bash
  python3 demo-video/seed_demo_data.py
  ```

- **By hand:** sign in as the Owner and add products under **Master, Products**, a price list under **Master, Price lists**, and stock through **Stock, Opening import**.
- **CSV:** under **Master, Imports**, download the templates, fill them in and upload them in this order: categories, products, price lists, then opening stock.
- **Ready-made companies:** start the backend with synthetic tenants ([section 5](#5-run-only-the-backend)).

---

## 9. Tests and checks

**Backend** (Docker must be running, because the tests start their own PostgreSQL with Testcontainers):

```bash
cd backend
./gradlew build            # compile, static checks, formatting check and all tests
./gradlew test             # tests only
./gradlew spotlessApply    # fix formatting
```

**Frontend:**

```bash
cd frontend
pnpm typecheck && pnpm lint && pnpm test     # all unit tests
pnpm format:check                            # formatting
pnpm check:api-drift                         # API client matches the contract
pnpm build && pnpm check:csp                 # production build + security policy check
pnpm --filter @distributor/retailer-portal budget   # portal size budget
```

**End-to-end browser tests (Playwright):**

```bash
cd frontend
pnpm --filter @distributor/distributor-web exec playwright install chromium   # once
pnpm --filter @distributor/distributor-web e2e
pnpm --filter @distributor/retailer-portal e2e
```

**Load tests:** k6 scripts are in [loadtest/](loadtest/README.md). They have not been run yet.

## 10. Build for production

```bash
# Backend: a runnable jar, or a Docker image
cd backend
./gradlew bootJar                                   # → backend/build/libs/distributor-platform.jar
docker build -t distributor-api .                   # uses backend/Dockerfile

# Frontend: static files
cd ../frontend
pnpm build                                          # → apps/distributor-web/dist, apps/retailer-portal/dist
pnpm headers:build                                  # nginx security-header snippets (frontend/deploy/)
```

Without the `local` profile, the backend reads its settings from environment variables: `DB_URL`, `DB_USER`, `DB_PASSWORD`, `DB_CONSOLE_USER`, `DB_CONSOLE_PASSWORD`, the `MAIL_*` settings, and others. It deliberately has no database defaults.

The cloud setup (Terraform) is in [infra/terraform/cell/](infra/terraform/cell/README.md), and the alerts and dashboard are in [infra/observability/](infra/observability/README.md). Neither has been applied to a real cloud account yet. See the [production cell runbook](docs/operations/production-cell-runbook.pdf).

## 11. Stop, reset and clean up

| Goal | Command |
|---|---|
| Stop the backend and web apps | `Ctrl+C` in terminals 2, 3 and 4 |
| Stop the database and fake services, keep the data | `docker compose stop` |
| Start them again | `docker compose up -d` |
| **Delete all local data** and start blank | `docker compose down -v`, then repeat [section 4.3](#43-terminal-1-database-and-fake-services) |

## 12. Troubleshooting

| Problem | Fix |
|---|---|
| Backend: "Connection to localhost:55432 refused" | The database isn't running. Run `docker compose up -d`, wait for `healthy`, and check that `.env` has `POSTGRES_PORT=55432`. |
| Backend: "Could not resolve placeholder 'DB_URL'" | You forgot `SPRING_PROFILES_ACTIVE=local`. |
| Backend: wrong Java version or toolchain error | Install JDK 25 and set `JAVA_HOME` to it. |
| Browser: "Tenant not found" | Use the full address `http://demo.app.localhost:5173`, not `localhost:5173`. |
| `demo.app.localhost` doesn't open | Use Chrome or Firefox. Otherwise add `127.0.0.1 demo.app.localhost demo.shop.localhost` to your hosts file. |
| "Port 5173 is already in use" | An earlier dev server is still running. Stop it, or find it with `ss -ltnp \| grep 5173` (Linux) or `lsof -i :5173` (macOS). |
| SMS code never arrives | It is never sent. Read it from `docker logs -f distributor-sms-sink-1`. |
| Lists are empty after sign-in | The demo company has no products yet. See [section 8](#8-add-demo-data). |
| "Plan limit reached" | The demo company is on the TRIAL plan (1 warehouse, 5 users, 100 retailers). |
| Login locked after many wrong passwords | Restart the backend; the limit is kept in memory. |
| `pnpm: command not found` | Run `corepack enable`, or `npm install -g pnpm@10`. |
| Backend tests fail at start-up | Docker isn't running (Testcontainers needs it). |

---

## 13. Demo videos

The videos are recorded from the real running app (no mock screens), with captions at the bottom and no sound. Section 12 of the [Local demo guide](docs/operations/local-demo-guide.pdf) explains each version and how to present it.

| Version | Length | Shows | Files |
|---|---|---|---|
| **A: core flow** | 7 min 33 s | One order end to end: a shop orders on the phone portal, staff accept it, the warehouse picks it, it is dispatched, the driver delivers and collects cash, and the balance updates | `product-tour.mp4`, `product-tour.webm` |
| **B: core flow plus setup** | about 10–12 min (planned) | Chapters 1–9 of version C. Not recorded as a separate video | `version-c/chapters/01`–`09` |
| **C: complete tour** | 28 min 17 s | Every built feature in 13 chapters: intro, overview, setup and people, master data, stock and warehouse, retailer portal, office orders, warehouse picking, dispatch and delivery, returns, money, control and reports, closing | `product-tour-complete.mp4`, `product-tour-complete.webm` |

The video files total about 480 MB, so they are **not stored in this repository**. Ask the project owner for a copy. The scripts that record them, and how to record them again, are in [demo-video/](demo-video/README.md).

## 14. All documents

All documents are PDFs. The Markdown sources are in [.doc-sources/docs/](.doc-sources/docs/), and `python3 .doc-sources/tools/build.py` rebuilds the PDFs.

**Tutorials**
- [Platform tutorial: features and how to run](docs/operations/platform-tutorial.pdf)
- [Local demo guide: run on a laptop and show a client](docs/operations/local-demo-guide.pdf)
- [Start here: reading guide](docs/start-here.pdf)

**Product and planning**
- [Product requirements (PRD)](docs/product/prd.pdf)
- [Project plan](docs/planning/project-plan.pdf)
- Backlogs: [Database](docs/planning/backlog/database.pdf) · [Backend](docs/planning/backlog/backend.pdf) · [Frontend](docs/planning/backlog/frontend.pdf) · [Platform and QA](docs/planning/backlog/platform-qa.pdf)
- [CTO review resolution](docs/reviews/2026-12-15-cto-review-resolution.pdf)

**Architecture and design**
- [System architecture](docs/architecture/system-architecture.pdf)
- [Tech stack](docs/architecture/tech-stack.pdf)
- [Database design](docs/architecture/database-design.pdf)
- [API design](docs/architecture/api-design.pdf) · [API reference (201 operations)](docs/architecture/api-reference.pdf)
- [UX screen inventory](docs/design/ux-screen-inventory.pdf)
- [Architecture decision records (all 18 ADRs)](docs/adr/all-adrs.pdf)

**Engineering**
- [Engineering standards](docs/engineering/engineering-standards.pdf)
- [Contributing guide](CONTRIBUTING.md)
- Frontend: [Accessibility audit](frontend/docs/accessibility-audit.md) · [Device matrix](frontend/docs/device-matrix.md)

**Operations and launch**
- [SLOs and alerting](docs/operations/slos-and-alerting.pdf)
- [Operational runbooks](docs/operations/runbooks.pdf) · [On-call](docs/operations/on-call.pdf) · [Production cell runbook](docs/operations/production-cell-runbook.pdf)
- [Security review (OWASP ASVS L2)](docs/operations/security-review-asvs-l2.pdf)
- [Go / no-go checklist](docs/operations/go-no-go-checklist.pdf)
- [Pilot company onboarding runbook](docs/operations/pilot-tenant-onboarding-runbook.pdf)
- [Cost model](docs/operations/cost-model.pdf) · [Capacity report template](docs/operations/capacity-report-template.pdf)

**Team packs**
- [development-team-docs/](development-team-docs/): the same documents numbered 00–25 in reading order.
- [lead-assignments/](lead-assignments/): task split and assignments for the Database, Backend and Frontend leads.

## 15. Repository layout

```text
backend/               Spring Boot 4 API, Java 25 (modular monolith); Flyway migrations in src/main/resources/db
frontend/              pnpm workspace: apps/distributor-web, apps/retailer-portal, packages/ui, api-client, config
database/              database notes and design material
infra/terraform/       cloud "cell" modules (not applied yet)
infra/observability/   alert rules and dashboard
loadtest/              k6 load-test scripts (not run yet)
demo-video/            scripts that record the demo videos and seed demo data
docs/                  all documents as PDFs
development-team-docs/ the same documents, numbered for the team
lead-assignments/      lead task assignments
.doc-sources/          Markdown sources of the documents and the PDF build tool
docker-compose.yml     local PostgreSQL, Flyway, Mailpit, SMS sink, S3Mock
.env.example           local settings template (copy to .env)
```

**Stack:** Java 25, Spring Boot 4, PostgreSQL 18 (row-level security), Flyway, React and TypeScript (Vite, TanStack Query, Tailwind, shadcn/ui), Playwright, Docker, Terraform. Details: [Tech stack](docs/architecture/tech-stack.pdf).

## 16. Known limits

- Not deployed: it runs locally only. No staging or production environment exists yet.
- Not load tested, and the external security test has not been done.
- No PDF invoice or PDF statement yet; statements are on screen and as exports.
- No delivery-date choice at portal checkout. Portal notifications can't be marked as read.
- Real SMS and e-mail providers are not connected; local runs use fake sinks.
- The portal and delivery app have not been tried on a range of real phones.
- Open security decisions are listed in the [security review](docs/operations/security-review-asvs-l2.pdf).

## 17. Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Engineering standards](docs/engineering/engineering-standards.pdf). Before opening a change, run the checks in [section 9](#9-tests-and-checks).
