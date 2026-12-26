# Distributor Operations Management Platform

A distributor-first operations platform — orders, stock ledger, warehouse picking, dispatch and offline-capable delivery, receivables and audit — with a lightweight, mobile-first ordering portal for retailers. Multi-tenant SaaS built as regional cells so it can scale worldwide.

> **Status:** design approved for MVP; implementation starts with Sprint 0. See the [Project Plan](docs/planning/project-plan.md).

## Stack

Java 25 + Spring Boot 4 · PostgreSQL 18 · React + TypeScript (Vite, TanStack Query, Tailwind, shadcn/ui) · Docker · Terraform · GitHub Actions. Details: [Tech Stack](docs/architecture/tech-stack.md).

## Repository layout

```text
backend/      Spring Boot API (modular monolith)          — created in Sprint 0
frontend/     distributor-web, retailer-portal, packages  — created in Sprint 0
infra/        Terraform cell and global modules           — Sprint 3
load-tests/   k6 scripts                                  — Sprint 9
docs/         product, architecture, design, engineering, planning, operations, ADRs
```

## Getting started

Local setup instructions arrive with Sprint 0 (`make up`, `make api`, `make web`). Until then, start with the [documentation index](docs/README.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) and the [Engineering Standards](docs/engineering/engineering-standards.md).
