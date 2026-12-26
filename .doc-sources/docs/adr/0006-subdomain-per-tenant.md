# ADR 0006: Subdomain per tenant

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Requests must be routed to the tenant's home cell before authentication, and users need a stable URL.

## Decision
Each tenant gets `{tenant}.app.example.com` (staff) and `{tenant}.shop.example.com` (retailers). Tenant is resolved from the host; custom domains later.

## Consequences
Routing works at the edge; requires wildcard DNS and certificates and careful cookie scoping (ADR 0013).

## Alternatives considered
Path-based tenants (/t/{tenant}) — harder to route at the edge and weaker browser isolation.
