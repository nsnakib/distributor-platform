# ADR 0017: Offline-capable delivery PWA

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Delivery staff often lose connectivity on routes.

## Decision
Delivery pages are a PWA; trips are cached; delivery actions are queued in IndexedDB with idempotency keys and device time, synced automatically; the server applies them in order and wins on conflict.

## Consequences
Deliveries can be recorded anywhere; requires careful conflict UX. A native Android app may replace it later.

## Alternatives considered
Online-only delivery pages (unreliable in the field), native app in the MVP (extra platform).
