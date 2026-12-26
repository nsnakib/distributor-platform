# ADR 0016: Minimal receivables ledger and credit check

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Credit-limit checks and the Accountant role need retailer balances, but full invoicing is out of the MVP.

## Decision
Append-only `receivable_entries` (OPENING_BALANCE, INVOICE at delivery, PAYMENT, CREDIT_NOTE, ADJUSTMENT) with `retailer_balances` updated in the same transaction. Retailer payment references are verified by the Accountant. Credit check: balance + open orders + new order <= credit limit, else ON_HOLD.

## Consequences
Credit control and balances work from day one; statutory tax invoices and payment gateways come later.

## Alternatives considered
No credit checks in the MVP (rejected: core distributor need).
