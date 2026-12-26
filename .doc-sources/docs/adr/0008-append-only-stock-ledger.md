# ADR 0008: Append-only stock ledger with balances in the same transaction

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Stock figures must be correct, explainable and never oversold under concurrency.

## Decision
Every stock change is an immutable row in `stock_movements`; `stock_balances` (on_hand, reserved) is updated in the same transaction with row locks taken in a fixed order (warehouse, product). Nightly reconciliation recomputes balances from movements.

## Consequences
Full traceability and fast reads. Corrections are new movements, never edits.

## Alternatives considered
Mutable stock totals only (no audit trail), event sourcing everything (complexity).
