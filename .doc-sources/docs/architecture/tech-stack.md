| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Head of Engineering |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Tech Stack

> **Decision:** Java 25 + Spring Boot 4 backend, PostgreSQL 18, React + TypeScript web apps (staff app and mobile-first retailer portal with an offline-capable delivery PWA), deployed as portable regional cells. Rules for using this stack are in the [Engineering Standards](../engineering/engineering-standards.md); the architecture is in [System Architecture](system-architecture.md).

**Change log**
- 2.0 (2026-12-15): merged summary and detailed reference; canonical stages; SMS/OTP, PWA/offline, portability; tool versions moved to build files.
- 1.0 (2026-12-15): first version (two PDFs).

---

## 1. Why this stack

| Need | Choice that meets it |
|---|---|
| Correct orders, stock and balances under concurrency | PostgreSQL transactions and row locks; Spring `@Transactional` |
| Strict isolation between distributors | Hibernate tenant filter + PostgreSQL row-level security |
| Large hiring pool and long-term support | Java LTS + Spring Boot; React + TypeScript |
| One API for two web apps and a future Android app | REST + OpenAPI with generated clients |
| Field use on low-end phones with poor connectivity | PWA with offline queue; strict JS budgets |
| Global expansion and residency | Portable cell building blocks: containers, PostgreSQL, S3-compatible storage, Redis |

**Alternatives considered:** Quarkus (smaller ecosystem; its startup/memory advantages do not matter for one API per cell), NestJS (second backend language for a Java team), microservices (operational cost without evidence), GraphQL (more complex caching and authorisation). See [ADR 0001](../adr/0001-backend-and-frontend-stack.md).

## 2. Version policy

- The table below lists **version lines**. Exact versions are pinned in `backend/gradle/libs.versions.toml` and `frontend/pnpm-lock.yaml`, never in documents.
- Runtimes stay on supported LTS lines; Spring Boot stays on a line with open-source support.
- Dependabot opens weekly PRs; patch/minor merge on green CI; majors need a short upgrade note.
- A new dependency needs a reason in the PR; abandoned or single-maintainer libraries are avoided on core paths.

| Runtime / platform | Line | Notes |
|---|---|---|
| Java | 25 LTS | Eclipse Temurin; virtual threads enabled |
| Spring Boot | 4.0.x | Spring Framework 7, Jakarta EE 11, Hibernate 7, Jackson 3 |
| Gradle | 9.x | Kotlin DSL, version catalog, configuration cache |
| PostgreSQL | 18 | Managed in production; RLS, partitioning, native `uuidv7()` |
| Node.js | 24 LTS | Build tooling only |
| pnpm | 10.x | Frontend workspace |
| TypeScript | 5.x | `strict` |
| React | 19 | Both apps |
| Vite | 7.x | Dev server and build |

## 3. Architecture at a glance

```mermaid
flowchart TB
  dw[distributor-web<br/>React, desktop/tablet] --> lb
  rp[retailer-portal<br/>React PWA, mobile-first] --> lb
  dl[delivery pages<br/>PWA, offline queue] --> lb
  lb[Load balancer<br/>TLS, per-tenant rate limits] --> api
  subgraph cell[Regional cell]
    api[Spring Boot API<br/>N stateless instances<br/>modular monolith]
    wk[Workers<br/>jobs, outbox relay]
    pg[(PostgreSQL 18<br/>primary + replica)]
    rd[(Redis<br/>stage 2)]
    s3[(S3-compatible storage)]
    api --- pg
    wk --- pg
    api --- rd
    api --- s3
  end
  wk --> ext[Email, SMS gateways]
```

## 4. Backend

| Area | Library / tool | Configuration notes |
|---|---|---|
| Web | Spring Web MVC | Virtual threads on; RFC 9457 Problem Details |
| Validation | Hibernate Validator | `@Valid` on request records; custom validators (SKU, E.164 phone, money) |
| Persistence | Spring Data JPA + Hibernate 7 | `open-in-view` off; batch inserts; tenant filter; `@Version` |
| Pool / driver | HikariCP, PostgreSQL JDBC | Pool size from config (start 10); `reWriteBatchedInserts=true` |
| Migrations | Flyway | Separate migrate step with the `migrator` role |
| Mapping | MapStruct | Compile-time mappers |
| Ids | Java UUID Generator | UUIDv7 assigned before insert |
| Security | Spring Security, OAuth2 Resource Server, Nimbus JOSE + JWT | Stateless; method security; ES256 keys with `kid` rotation; host-only cookies + CSRF ([ADR 0013](../adr/0013-session-cookies-and-csrf.md)) |
| Passwords | Argon2 (Bouncy Castle) | Argon2id tuned to ~200 ms |
| OTP | In-house `OtpService` + SMS adapter | Code hashing, attempt limits, spend caps ([ADR 0015](../adr/0015-retailer-phone-otp.md)) |
| Phone numbers | libphonenumber | Parse and store E.164 |
| Rate limiting | Bucket4j | In-memory (stage 1), Redis-backed (stage 2) |
| Jobs | Spring Scheduling + ShedLock + `TenantJobRunner` | One tenant per transaction ([ADR 0014](../adr/0014-tenant-context-for-jobs.md)) |
| Resilience | Resilience4j | Timeouts, retries, circuit breakers on email/SMS |
| Messaging | Transactional outbox + relay worker | In-process dispatch; managed queue at stage 2 |
| Email / SMS | Spring Mail behind `EmailSender`; `SmsSender` with local gateway + international fallback | Mailpit and a fake SMS sink locally |
| CSV | Apache Commons CSV | Streaming, row-level error report |
| API docs | springdoc-openapi | Swagger UI off in production; spec exported in CI |
| Observability | Actuator, Micrometer (Prometheus), Micrometer Tracing (OpenTelemetry), structured JSON logging, Sentry | Tenant label top-50 only; PII scrubbing |
| Tests | JUnit, AssertJ, Mockito, Spring Boot Test, Testcontainers, ArchUnit, jqwik, WireMock | Real PostgreSQL in integration tests |
| Build quality | Spotless (google-java-format), Error Prone + NullAway, JaCoCo | Warnings fail the build |

## 5. Frontend

| Area | Library / tool | Notes |
|---|---|---|
| UI | React 19, TypeScript strict | Two apps in a pnpm workspace |
| Routing | React Router | Lazy routes |
| Server state | TanStack Query | Keys include tenant and filters |
| Tables / long lists | TanStack Table, TanStack Virtual | Server pagination; virtualise > 100 rows |
| Forms | React Hook Form + Zod | Problem Details mapped to fields |
| API client | orval | Generated from OpenAPI into `packages/api-client` |
| Styling | Tailwind CSS 4, shadcn/ui (Radix) | Design tokens; logical properties only (RTL-ready) |
| Icons / charts | lucide-react, Recharts | Charts lazy-loaded |
| i18n | i18next + react-i18next, Intl | English + Bangla at launch |
| PWA / offline | vite-plugin-pwa (Workbox), Dexie (IndexedDB) | Portal installable; delivery action queue ([ADR 0017](../adr/0017-offline-delivery-pwa.md)) |
| Barcode | Native `BarcodeDetector` where available; keyboard-wedge scanners as input | No camera dependency required |
| Monitoring | @sentry/react, web-vitals | Source maps from CI |
| Quality | ESLint (typescript, react-hooks, jsx-a11y), Prettier, Lefthook + lint-staged | |
| Tests | Vitest, Testing Library, MSW, Playwright, Storybook + a11y addon, size-limit, Lighthouse CI | Mobile viewports and throttled network in Playwright |

## 6. Data

PostgreSQL 18 features used: row-level security, declarative partitioning (ledgers at stage 2), `pg_stat_statements`, `pg_trgm`, `citext`, `jsonb` (audit snapshots, outbox payloads only). Full design in [Database Design](database-design.md).

**Connection budget:** API instances × pool size + workers + migration headroom < 80% of `max_connections`; add PgBouncer (transaction pooling) when the budget is exceeded.

## 7. Infrastructure (reference: AWS)

Inside a cell only portable building blocks are used ([ADR 0011](../adr/0011-reference-cloud-and-portability.md)).

| Need | Reference service | Portable equivalent | Stage |
|---|---|---|---|
| API and workers | ECS on Fargate | Any container platform | 1 |
| Load balancing, TLS | ALB + ACM | Any L7 load balancer | 1 |
| Database | RDS for PostgreSQL (Multi-AZ, PITR) | Managed or self-run PostgreSQL | 1 |
| Files | S3 | S3-compatible (e.g. MinIO) | 1 |
| Secrets | Secrets Manager | Vault | 1 |
| Email | SES | Any SMTP/API provider | 1 |
| SMS | Local gateway + international fallback | — | 1 |
| Web apps | S3 + CloudFront | Any CDN | 1 |
| Observability | Managed Prometheus/Grafana, Loki, Tempo (or CloudWatch) | Grafana stack | 1 |
| Cache, rate limits, queue | ElastiCache for Redis | Redis | 2 |
| Read replica | RDS replica | PostgreSQL streaming replica | 2 |
| Global routing | CloudFront Functions + Route 53 | Any edge with routing | 4 |
| Global tenant directory | DynamoDB global tables | Replicated key-value store | 4 |
| Infrastructure as code | Terraform: `cell` module + `global` module | — | 1 |

Costs per stage: [Cost Model](../operations/cost-model.md).

## 8. CI/CD (GitHub Actions)

```text
Pull request
  backend : spotless -> compile (Error Prone, NullAway) -> unit -> integration (Testcontainers)
            -> tenant isolation suite -> ArchUnit -> JaCoCo -> OpenAPI diff
  frontend: install -> lint -> type check -> unit -> api-client drift -> build
            -> size-limit -> Storybook + axe
  security: CodeQL, secret scan, dependency review

Merge to main
  images -> Trivy -> registry -> migrate staging -> deploy staging
  -> smoke -> Playwright critical journeys (desktop + throttled mobile) -> Lighthouse CI

Release (manual approval)
  migrate production -> rolling deploy -> 15-min health watch -> auto rollback on failure
```

## 9. Local development

| Service (docker compose) | Port | Purpose |
|---|---|---|
| postgres 18 | 5432 | Database; init script creates `migrator`, `app`, `outbox_relay`, `maintenance` roles |
| mailpit | 8025 / 1025 | Captures email |
| sms-sink (fake gateway) | 8026 | Captures SMS/OTP codes |
| minio | 9000 / 9001 | S3-compatible storage |
| redis (from stage 2) | 6379 | Cache, rate limits |
| backend | 8080 | API; Swagger UI `/swagger-ui.html` |
| distributor-web | 5173 | Vite; proxies `/api` |
| retailer-portal | 5174 | Vite; proxies `/api` |

Local tenant subdomains use `*.localhost` (e.g. `demo.app.localhost:5173`), which browsers resolve to 127.0.0.1. `make up | api | web | test | seed | client` wrap common commands.

## 10. Repository layout

```text
distributor-platform/
├── backend/                 Spring Boot (Gradle)
│   └── src/main/java/com/distributor/platform/
│       ├── common/          errors, security, tenant context, money, audit, outbox, jobs
│       ├── auth/ tenant/ catalogue/ route/ retailer/ pricing/ order/
│       └── inventory/ warehouse/ delivery/ receivable/ audit/ notification/ importing/
├── frontend/
│   ├── apps/distributor-web/
│   ├── apps/retailer-portal/
│   └── packages/ui/ api-client/ config/
├── infra/terraform/         modules/cell, modules/global, envs/staging, envs/production
├── load-tests/              k6
├── docs/                    see docs/README.md
├── docker-compose.yml, Makefile, .env.example
└── .github/                 workflows, CODEOWNERS, PR template, dependabot.yml
```

## 11. Configuration

| Variable | Used by | Note |
|---|---|---|
| `DB_URL`, `DB_USER`, `DB_PASSWORD` | API | `app` role |
| `DB_MIGRATOR_*`, `DB_OUTBOX_RELAY_*`, `DB_MAINTENANCE_*` | Migrate step, relay, maintenance | Never available to request-serving code |
| `DB_POOL_SIZE` | API | Default 10 |
| `JWT_SIGNING_KEYS` | API | Current + previous ES256 keys |
| `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL` | API | 15m, 14d |
| `CELL_ID`, `REGION` | API | Token issuer and routing |
| `SMS_PRIMARY_*`, `SMS_FALLBACK_*`, `SMS_DAILY_CAP_DEFAULT` | API | Gateways and spend cap |
| `MAIL_PROVIDER`, `MAIL_FROM` | API | smtp locally |
| `S3_BUCKET`, `S3_ENDPOINT` | API | MinIO locally |
| `SENTRY_DSN`, `OTEL_EXPORTER_OTLP_ENDPOINT` | API, web | Per environment |
| `VITE_SENTRY_DSN` | Web (build) | No secrets in frontend variables; API base is the current host |

## 12. Deliberately left out

- **Microservices** — modular monolith per cell; extract only with evidence.
- **Kubernetes** — managed containers suffice until stage 3.
- **GraphQL** — REST + OpenAPI fits the workflows.
- **Kafka** — outbox + managed queue first.
- **Native mobile apps** — PWA first; Android delivery app after the MVP.
- **Next.js** — SPAs talking to a separate API.
