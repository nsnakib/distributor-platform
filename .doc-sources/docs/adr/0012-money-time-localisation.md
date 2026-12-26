# ADR 0012: Money, time and localisation

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
The product will run in many countries and currencies.

## Decision
Money as integer minor units with ISO 4217 currency and the currency's exponent; timestamps in UTC; tenant and warehouse IANA time zones for business days; all UI text in message files (English, Bangla at launch); CSS logical properties.

## Consequences
New markets are mostly configuration.

## Alternatives considered
Floating-point money, local-time storage, hard-coded formats.
