# Resume guide (updated 2026-12-22)

Tracker: `PROGRESS.md`. Nothing is running. Sprints 0 to 8 are built and verified (code, config and tests). Sprint 9 is built as far as this workspace allows: what remains needs real infrastructure, accounts or people, see below. The go/no-go checklist (`.doc-sources/docs/operations/go-no-go-checklist.md`) says NO-GO today.

## Commands

- Backend (from `backend/`): `export JAVA_HOME=$HOME/.local/jdks/jdk-25.0.5.1+2` then `./gradlew build`. Last full run 2026-12-22: green (126 tests).
- Frontend (from `frontend/`): `source ~/.nvm/nvm.sh; nvm use 24`, then `pnpm install --frozen-lockfile`, `pnpm -r typecheck`, `pnpm lint`, `pnpm -r test`, `pnpm -r build`, `pnpm prettier --check .`, `pnpm check:api-drift`. Last full run 2026-12-22: green (distributor-web 644, retailer-portal 207, ui 316, api-client 23). Also `pnpm check:csp` (after build: no inline code in the built HTML), `pnpm headers:build` (regenerates the nginx header snippets in `frontend/deploy/`), `pnpm lighthouse` (Lighthouse CI; needs Chrome; last local run covered the two sign-in pages only). Playwright e2e (separate, not in `pnpm -r test`): `pnpm --filter @distributor/distributor-web e2e` (8 tests) and `pnpm --filter @distributor/retailer-portal e2e` (9 tests), mocked API; portal bundle budget: `pnpm --filter @distributor/retailer-portal budget` (login 151.0 KB, catalogue 162.2 KB gzip, limit 170).
- API contract: `backend/src/main/resources/openapi/api-v1.yaml` (201 operations). It is now edited by hand (the generator scripts were scratch files). After changing it: `pnpm generate` then `pnpm check:api-drift` in `frontend/`. A baseline copy is in `backend/src/test/resources/openapi/api-v1.baseline.yaml`; `OpenApiBreakingChangeTest` fails on breaking changes. After a reviewed breaking change run `./gradlew refreshOpenApiBaseline`. `./gradlew exportOpenApi` copies the contract to `build/openapi/`.
- Local stack: `docker compose up` (Postgres 18 on port 55432, Mailpit). Demo login `owner@demo.local` / `demo-owner-password` with profile `local`. Synthetic tenants: set `app.dev-seed.synthetic-tenants=100` (owners `owner@synthetic-001.local` / `synthetic-owner-password`).

## State by sprint

| Sprint | Backend | Frontend | Platform and QA |
|---|---|---|---|
| 0, 1 | Done | Done | Not started (CI, repo rules) |
| 2 | Done | Done (portal users tab, category move and rule overlap warning added in the last pass) | Partly (see below) |
| 3 | Done | Done | Not started |
| 4 | Done | Done | Partly |
| 5 | Done | Done (pick queue, picking screen, cancel after picking, trips and dispatch board) | Not started |
| 6 | Done | Done (delivery PWA with offline queue, check-in, returns, reschedule) | PQ-6.01 needs a real driver |
| 7 | Done (payments, adjustments, statement, discrepancies, audit log, dashboard, exports, notifications, outbox relay, dispatch SMS, onboarding) | Done | PQ-7.01 (needs monitoring stack), PQ-7.02 (regression pack) not started |
| 8 | Done (`/api/v1/portal/*`) | Done (retailer portal, installable PWA, bundle under 170 KB) | PQ-8.01 needs real devices |
| 9 | Done in code: plan quotas, outbound timeouts, graceful shutdown, API security headers, 1 MiB body limit, no default DB credentials (BE-9.01/03/04). BE-9.02 waits for the k6 run | Done in code: accessibility tests and fixes, CSP and headers, Lighthouse CI config, RUM module (FE-9.01-03); real-device and screen-reader checks not yet executed | Drafted only, nothing run: k6 scripts in `loadtest/`, Terraform `infra/terraform/cell/`, SLO rules and dashboard in `infra/observability/`, runbooks, ASVS checklist, go/no-go checklist, pilot runbook (all in `.doc-sources/docs/operations/`) |

Sprint 5 backend: pick tasks (created when an order is accepted), start / record / complete (short picks release stock and open a SHORT_PICK discrepancy), cancellation of picking/packed orders (releases what is still reserved, records put-away), delivery trips (plan, edit, replace orders, dispatch all-or-nothing with DISPATCH movements, cancel). Trip mark-returned, check-in and deliveries are Sprint 6.

## Needs people, accounts or infrastructure (cannot be finished in this workspace)

- PQ-0.x, PQ-1.x: repository, branch protection, CI gates. The workspace is not a git repository.
- PQ-2.01: log shipping, traces, Sentry need accounts. PQ-2.02: run the seeder on staging. PQ-2.03, PQ-5.01: need design-partner data and staff.
- PQ-3.01: the production cell root module is written (`infra/terraform/cell/`: network, ECS Fargate, ALB, KMS, S3, secrets, alarms) and passes `terraform fmt` and `validate` (run with Docker); it has never been planned or applied. PQ-3.02 needs the AWS Pricing Calculator.
- PQ-4.01 and PQ-9.03: alert rules (`inventory-alerts.yml`, `slo-alerts.yml`, checked with `promtool`) and dashboards are in `infra/observability/` but have not been loaded into a live Prometheus or Grafana. Prometheus cannot scrape yet: `/actuator/**` is denied on the public port (ASVS gap G5); choose a management port inside the VPC.
- PQ-9.01: k6 scripts in `loadtest/` have never run (k6 is not installed here); BE-9.02 (fixing what the load test finds) waits for them. PQ-9.02: restore drill not done. PQ-9.04: external pen test and scans not done (no CI exists). PQ-9.05: go/no-go and pilot runbook need the evidence.
- FE-9.01 / 9.03: manual screen-reader checks and the real-device matrix (`frontend/docs/`) are to be executed by a person. RUM has no collector endpoint.
- Not built, found by the ASVS review (`security-review-asvs-l2.md`, section 4.1): Hibernate tenant filter (ADR 0003 says it exists; only RLS does), password minimum 12, session lifetimes and session list/revoke, Owner MFA, S3 file store, tenant write freeze (`writes_frozen_until`), edge (WAF/CDN), CI and scanning.

## Known decisions to raise with the Head of Engineering

Spring Boot 4.2.0 vs documented 4.0.x; invitation links and OTP are sent right after commit, not through the outbox; rate limits are in memory; 4xx responses are not stored by the idempotency component; import jobs run in process (stuck ones are now requeued after 15 minutes); the design's pick-line example uses `NOT_FOUND_IN_LOCATION` but the database allows only `OUT_OF_STOCK`, `DAMAGED`, `NOT_FOUND`, `OTHER`; the PDFs under the docs folder were not regenerated for the four new error codes. The outbox relay runs as the `app` role per tenant under row-level security, not as a separate `outbox_relay` role. Duplicate payment references return a validation error, not the design's 201 with a `POSSIBLE_DUPLICATE_PAYMENT` warning. Not built (not in a Sprint 1 to 8 backlog task, but in the API design): PDF output for `GET /retailers/{id}/statement` and the whole `GET /orders/{id}/invoice` endpoint; export jobs accept no filters; portal checkout has no delivery-date field and portal notifications cannot be marked read.

Sprint 9 configuration notes: the default profile no longer has database user/password defaults (set `DB_URL`, `DB_USER`, `DB_PASSWORD`, `DB_CONSOLE_USER`, `DB_CONSOLE_PASSWORD`; the `local` profile keeps the Docker Compose values). New optional variables: `FORWARD_HEADERS_STRATEGY` (set `native` behind a load balancer), `SHUTDOWN_TIMEOUT` (default 30 s), `MAIL_USERNAME`, `MAIL_PASSWORD`, `MAIL_AUTH`, `MAIL_STARTTLS`. Plan quotas (`PlanLimits`): TRIAL 5 staff / 1 warehouse / 100 retailers, STANDARD 50 / 10 / 5000, ENTERPRISE unlimited. The internal API reference is generated: `python3 .doc-sources/tools/gen_api_reference.py` (needs PyYAML). PDFs: `cd .doc-sources/tools && npm install && cd ../.. && python3 .doc-sources/tools/build.py`.
