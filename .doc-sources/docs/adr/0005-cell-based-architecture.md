# ADR 0005: Cell-based architecture with a global control plane

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
The product must scale to many countries, respect data residency and limit blast radius.

## Decision
Independent regional cells, each a full copy of the stack for a bounded set of tenants, behind a small global control plane (tenant directory, onboarding, billing). MVP is one cell with the directory behind an interface.

## Consequences
Horizontal growth by adding cells; residency by region; failures contained to one cell. Requires tenant-move tooling and per-cell operations automation.

## Alternatives considered
Single global deployment (blast radius, residency), per-tenant deployments (cost).
