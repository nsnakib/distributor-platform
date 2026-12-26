# Load tests (PQ-9.01)

k6 scripts for the platform API. **Status: written, syntax-checked with `node --check`, never run.** k6 is not installed on the author's machine and no staging cell exists yet, so no result, threshold outcome or capacity number exists. The capacity report template is at [`.doc-sources/docs/operations/capacity-report-template.md`](../.doc-sources/docs/operations/capacity-report-template.md) and is empty on purpose.

Expect to fix small mismatches on the first `smoke.js` run: routes and payloads were taken from `backend/src/main/resources/openapi/api-v1.yaml`, not exercised against a live API.

## What is here

| File | Purpose |
|---|---|
| `scripts/smoke.js` | 1 VU, 1 iteration of every flow. Run first on any new environment |
| `scripts/peak-mix.js` | Planned peak (`MULTIPLIER=1`) or 2x peak (`MULTIPLIER=2`, gate G4), 20 min hold |
| `scripts/soak.js` | Peak mix held 4 h (`SOAK_HOLD`) |
| `scripts/delivery-sync-burst.js` | Drivers reconnect together and `POST /deliveries/sync`; then replay for idempotency |
| `lib/` | config (env), http (host, Origin, idempotency, metrics), auth (staff login, OTP, refresh), sessions, fixtures, flows, shape |
| `tools/sms-sink.mjs` | Staging SMS gateway stand-in that lets k6 read OTP codes (portal flows) |
| `seed/portal-users.sql` | Creates retailer portal users (not yet executed) |
| `package.json` | Only for `npm run check` (syntax check of every file) |

## Flows (routes from the OpenAPI contract)

| Flow | Requests | Kind |
|---|---|---|
| Portal order | `GET /portal/catalogue`, `GET /portal/cart`, `PUT /portal/cart` (If-Match), `POST /portal/orders` (Idempotency-Key), `GET /portal/orders/{id}` | read / write |
| Staff order | `GET /retailers`, `GET /products`, `POST /orders` with `submit:true`, `GET /orders/{id}` | read / write |
| Approve queue | `GET /orders?status=ON_HOLD`, `POST /orders/{id}/approve` | read / write |
| Pick list | `GET /pick-tasks`, `POST /pick-tasks/{id}/start`, `.../lines/{lineId}/pick`, `.../complete` | read / write |
| Payments | `GET /payments`, `GET /receivables/balances`, `POST /payments` | read / write |
| Dashboard | `GET /dashboard/summary`, `GET /orders?sort=-createdAt`, `GET /stock/balances` | read |
| Delivery sync | `POST /deliveries/sync` (up to 100 actions, per-action `idempotencyKey`) | sync (own threshold) |

Requests are tagged `kind:read` (GET) or `kind:write`. Thresholds (`lib/config.js`): `http_req_duration{kind:read}` p95 < 300 ms, `{kind:write}` p95 < 500 ms, `unexpected_errors` < 0.1%, `checks` > 99.9%, `dropped_iterations` = 0. `unexpected_errors` counts network failures, 5xx and any 4xx a flow did not list as an acceptable business answer. 401, 403 and 429 are never acceptable. 409, 412 and 422 (stock short, version conflict, separation-of-duties refusal) are counted separately in `business_refusals`; if they exceed a few percent of orders the data set is exhausted, so restock and rerun.

## How the tenant is addressed

The API reads the tenant from the `Host` header (`{slug}.app.<domain>` staff, `{slug}.shop.<domain>` portal) and requires `Origin` to equal the host's own origin on every state-changing request (ADR 0013). Two modes:

| Mode | Set | Behaviour |
|---|---|---|
| Hosts (use for staging/prod-like) | `RESOLVE_TO=<LB ip>`, `STAFF_DOMAIN`, `PORTAL_DOMAIN`, `PUBLIC_SCHEME=https` | k6 `hosts` option resolves every tenant host to the load balancer; TLS and Host are exactly as a browser sends them |
| Host header (local) | `BASE_URL=http://localhost:8080`, `PUBLIC_SCHEME=http`, `STAFF_DOMAIN=app.localhost`, `HOST_PORT=` | URL is `BASE_URL`, `Host` header set per tenant |

`PUBLIC_SCHEME` must equal the API's `app.hosts.public-scheme`, otherwise every POST fails with `ORIGIN_NOT_ALLOWED`.

## Environment variables

| Variable | Default | Meaning |
|---|---|---|
| `BASE_URL` / `RESOLVE_TO` | none | one is required (see above) |
| `PUBLIC_SCHEME`, `STAFF_DOMAIN`, `PORTAL_DOMAIN`, `HOST_PORT` | https, app.example.com, shop.example.com, empty | host naming |
| `TENANTS` | none | comma list of slugs; else `TENANT_PREFIX` (`synthetic-`) + `TENANT_COUNT` (5) |
| `OWNER_PASSWORD` | required | password of every tenant Owner |
| `OWNER_EMAIL_TEMPLATE` | `owner@{slug}.local` | matches the backend seeders |
| `SMS_SINK_URL` | empty | enables portal flows; the sink's base URL |
| `PORTAL_PHONE_STYLE` | `loadtest` | `loadtest` or `synth`, see Seed data |
| `PORTAL_USERS_PER_TENANT` | 2 | portal sessions per tenant (limit: 20 OTP requests / h / IP) |
| `AUTH_MODE` | `shared` | `shared` or `per-vu` (see Sessions) |
| `STAFF_SESSIONS_PER_TENANT` | 1 | Owner sessions per tenant (a user is limited to 600 requests / min) |
| `DAILY_ORDERS`, `PEAK_HOUR_SHARE`, `PORTAL_SHARE` | 100000, 0.15, 0.3 | peak model (assumptions, see capacity template section 2) |
| `MULTIPLIER` | 1 | 1 = planned peak, 2 = 2x |
| `HOLD_SHARE`, `PICK_SHARE`, `DASHBOARDS_PER_SEC`, `PAYMENTS_VIEW_PER_SEC`, `PAYMENTS_RECORD_PER_SEC` | 0.1, 1, 3, 1, 0.2 | flow rates relative to orders / per second |
| `BIG_TENANT_SHARE` | 0 | share of traffic on the first tenant |
| `RAMP_UP`, `HOLD`, `RAMP_DOWN` | 5m, 20m, 2m | peak-mix stages; soak uses 10m, `SOAK_HOLD` (4h), 5m |
| `PRE_ALLOCATED_VUS`, `MAX_VUS` | 100, 1000 | arrival-rate VU pool; a non-zero `dropped_iterations` means raise `MAX_VUS` or add generators |
| `RESTOCK_QUANTITY` | 100000 | goods receipt per product at setup; 0 disables. Size it: orders in the run x lines x quantity x unit factor / products |
| `DRIVERS`, `BATCH_SIZE` | 50, 20 | delivery-sync burst: VUs and actions per batch (max 100) |
| `SYNC_P95_MS` | 2000 | proposed sync batch threshold (not in the PRD) |
| `READ_P95_MS`, `WRITE_P95_MS`, `MAX_ERROR_RATE` | 300, 500, 0.001 | thresholds |
| `SETUP_TIMEOUT` | 2h | setup signs in sessions at the pace the login limits allow |

## Seed data

1. **Tenants.** Two sources, both non-production only (the passwords are public):
   - **API seeder (small, loginable).** Run the API with `app.dev-seed.enabled=true` and `app.dev-seed.synthetic-tenants=N` (`SyntheticTenantSeeder`, profile `local` or a staging profile): tenants `synthetic-001..N`, Owner `owner@synthetic-NNN.local` with password `synthetic-owner-password`, one warehouse, two routes, 20 retailers, 10 products (piece and 24-piece case) with prices and opening stock. Use `OWNER_PASSWORD=synthetic-owner-password`. It creates no retailer portal users (step 2).
   - **Database generator (large).** `database/scripts/seed.sh` (see `database/seed/synthetic_tenants.sql`): tenants `synth-NNN`, hundreds of products and retailers, history, retailer portal users with phones `+8807<tenant 3 digits><n 6 digits>` (use `PORTAL_PHONE_STYLE=synth`, skip step 2) and staff on phone OTP. Its Owner has the placeholder hash `$argon2id$synthetic`, which cannot log in. Give the Owners a real hash copied from a seeded user, for example (as the table owner): `UPDATE core.users SET password_hash = (SELECT password_hash FROM core.users WHERE email = 'owner@synthetic-001.local') WHERE email LIKE 'owner@synth-%.test'`, then `OWNER_EMAIL_TEMPLATE='owner@{slug}.test'` and `OWNER_PASSWORD=synthetic-owner-password`. Not yet tried.
   Never seed a real cell with either.
2. **Portal users** (API-seeded tenants only; needed for portal flows): `psql "$DATABASE_URL" -v tenant_like='synthetic-%' -v users_per_tenant=2 -f loadtest/seed/portal-users.sql` as the table owner. Not yet executed.
3. **SMS sink** (portal flows): `node loadtest/tools/sms-sink.mjs 8081`, and start the API with `SMS_PRIMARY_URL=http://<sink>:8081/sms/primary` and `SMS_FALLBACK_URL=http://<sink>:8081/sms/fallback`. Set `SMS_SINK_URL=http://<sink>:8081`.
4. **Soak/volume realism:** add bulk history with `database/scripts/seed.sh` on the staging database before the run if the DB size should resemble a year of data (the sizes in `database/reports/` were measured on 1.4 GB).

## Required settings on the system under test

| Setting | Why |
|---|---|
| `ACCESS_TOKEN_TTL` longer than the run (for example `5h` for the soak) when `AUTH_MODE=shared` | sessions are signed in once; production keeps the 10 minute default. Never change it on a production cell |
| Metrics scraped (`/actuator/prometheus` reachable by Prometheus) and latency histogram buckets enabled | you need server-side numbers to compare with k6; see [SLOs](../.doc-sources/docs/operations/slos-and-alerting.md) section 6 (both are open items today) |
| Load generator not behind the same NAT as other clients | per-IP limits: login 30 / 15 min, OTP 20 / hour. The limiter is in-process and keyed on the TCP peer address |

## Sessions and rate limits (read this before a big run)

- Login is rate limited per IP (30 per 15 min) and per OTP IP (20 per hour); the limiter is per API instance. `AUTH_MODE=shared` therefore signs in `TENANT_COUNT x STAFF_SESSIONS_PER_TENANT` staff and `x PORTAL_USERS_PER_TENANT` retailer sessions once in `setup()`, sleeping on 429 (`Retry-After`). 5 tenants with 2 portal users each needs 10 OTP requests: fine. 100 tenants needs hours: split the generators across IPs or mint in batches.
- Shared sessions mean one user carries a tenant's traffic: the per-user limit is 600 requests / min (10 / s). Raise `STAFF_SESSIONS_PER_TENANT` or add tenants if the run sees 429 (`rate_limited_429` metric).
- `AUTH_MODE=per-vu` signs each VU in once and refreshes its own session through `POST /auth/refresh` (cookies `__Host-rt`, `__Host-csrf` and `X-CSRF-Token`, handled by hand). Use it only for a few VUs.
- Behind a load balancer the API sees the balancer's address for every client (`request.getRemoteAddr()`, no forwarded-header handling): with several generators the per-IP login limit is shared by the whole internet. Recorded as a gap in [security-review-asvs-l2.md](../.doc-sources/docs/operations/security-review-asvs-l2.md).

## Run

```bash
# 0. syntax only (no k6 needed)
cd loadtest && npm run check

# 1. smoke
k6 run -e RESOLVE_TO=10.0.1.10 -e TENANTS=synthetic-001 -e OWNER_PASSWORD=... scripts/smoke.js

# 2. planned peak, then 2x (gate G4); keep the summaries as evidence
k6 run -e RESOLVE_TO=... -e TENANT_COUNT=5 -e OWNER_PASSWORD=... -e SMS_SINK_URL=http://sink:8081 \
  --summary-export results/peak-1x.json scripts/peak-mix.js
k6 run ... -e MULTIPLIER=2 --summary-export results/peak-2x.json scripts/peak-mix.js

# 3. soak (4 h)
k6 run ... --summary-export results/soak.json scripts/soak.js

# 4. delivery-sync burst
k6 run ... -e DRIVERS=50 -e BATCH_SIZE=20 --summary-export results/sync-burst.json scripts/delivery-sync-burst.js
```

Run from a generator in the same region as the cell and size it so `dropped_iterations` stays 0 (about 1 vCPU per 300 rps is a starting guess, not a measurement). Stream k6 metrics to the observability stack with `--out experimental-prometheus-rw` (needs `K6_PROMETHEUS_RW_SERVER_URL`) so client and server timelines line up. Never point these scripts at a production cell with real tenants: they create orders, payments, trips and goods receipts.

## During a run: what to watch

HTTP RED from the SLO dashboard (`infra/observability/slo-dashboard.json`), Hikari pool (`hikaricp_connections_active/pending/timeout_total`), JVM heap and GC, RDS CPU, connections, latency and Performance Insights, `pg_stat_statements` top 20 afterwards (`database/perf/top_statements.sql`), outbox backlog (runbook query), disk growth. After the burst and the soak run the three reconciliation functions: `core.stock_reconciliation()`, `core.reservation_reconciliation()`, `core.receivable_reconciliation()`; any row is a failure.

## Known limits of these scripts

- Staff flows use the Owner role (holds every staff permission), not the real role split; per-role permission checks are cheap but not exercised separately.
- Approval flow: separation of duties can refuse an Owner approving what the same Owner created (BR-030); refusals are tolerated and counted.
- Delivery fixtures need stock, an `ACCEPTED` (not `ON_HOLD`) order and enough pick/trip capacity; if setup builds fewer deliveries than `DRIVERS x BATCH_SIZE`, the surplus VUs do nothing and the report must say so.
- No think-time distribution tuned to real user data; there is none yet. Arrival-rate scenarios are open-model so latency cannot throttle the load.
- Export/import load (large CSV) is not modelled; run those by hand ([runbook "export/import stuck"](../.doc-sources/docs/operations/runbooks.md)).
