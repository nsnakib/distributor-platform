# ADR 0003: Shared-schema multi-tenancy with row-level security

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Hundreds of small and mid-sized distributors must be served cheaply with strict data isolation.

## Decision
One schema per cell; `tenant_id` on every tenant-owned row. Isolation in three layers: tenant from host and token only, Hibernate tenant filter, PostgreSQL row-level security on `app.tenant_id` set per transaction. Cross-tenant test suite on every build.

## Consequences
Lowest cost per tenant and simple migrations. Every query and index must be tenant-first. Very large tenants move to dedicated cells.

## Alternatives considered
Database per tenant (operational cost at hundreds of tenants). Schema per tenant (migration fan-out, catalogue bloat).
