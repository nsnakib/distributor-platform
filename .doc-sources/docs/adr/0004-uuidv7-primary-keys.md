# ADR 0004: UUIDv7 primary keys generated in the application

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Ids must be globally unique (tenant moves between cells), safe to expose, and index-friendly.

## Decision
UUIDv7 primary keys generated in the application before insert. Human-friendly numbers (order_no, invoice_no) are separate per-tenant sequences.

## Consequences
Time-ordered ids keep B-tree inserts local. 16-byte keys are larger than bigint; acceptable at our scale.

## Alternatives considered
bigint sequences (collide across cells), UUIDv4 (random inserts hurt index locality).
