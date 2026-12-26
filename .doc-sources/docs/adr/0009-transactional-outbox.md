# ADR 0009: Transactional outbox for side effects

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Emails, SMS and events must be sent exactly when the business transaction commits.

## Decision
Side effects are written to `outbox_events` in the same transaction and delivered by the `outbox_relay` worker with retries and a dead-letter state.

## Consequences
No lost or phantom messages; consumers must be idempotent.

## Alternatives considered
Sending directly inside transactions (lost or duplicate messages on failure).
