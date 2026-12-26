# ADR 0014: Tenant context for background jobs

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Row-level security needs a tenant on every transaction, but jobs have no logged-in user.

## Decision
`TenantJobRunner` runs tenant-owned jobs one tenant per transaction with `SET LOCAL app.tenant_id` and audit actor `system:<job>`. Only two cross-tenant roles: `outbox_relay` (outbox table only) and `maintenance` (partitions only).

## Consequences
RLS is never bypassed by ordinary code; cross-tenant access is small, named and reviewed.

## Alternatives considered
A superuser connection for jobs (silent cross-tenant risk).
