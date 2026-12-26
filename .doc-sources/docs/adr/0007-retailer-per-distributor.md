# ADR 0007: One retailer account per distributor

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
A retailer may buy from several distributors, but each distributor's data must stay private.

## Decision
A retailer account exists inside one distributor's tenant. A person buying from two distributors has two accounts (one per subdomain).

## Consequences
All of a tenant's data lives in one cell; no cross-tenant identity. Slight inconvenience for multi-distributor retailers.

## Alternatives considered
Global retailer identity linked to many tenants (cross-cell data, harder isolation).
