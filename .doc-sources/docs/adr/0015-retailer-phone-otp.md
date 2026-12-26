# ADR 0015: Retailer login by phone and SMS one-time code

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Most retailers in the launch market do not use email and share low-end phones.

## Decision
Retailer users log in with an E.164 phone number and a 6-digit SMS code (5-minute expiry, 5 attempts, 60 s resend, per-phone/IP/tenant limits, daily SMS spend cap per tenant). SMS via a local gateway with an international fallback. Staff keep email + password.

## Consequences
Easy onboarding for retailers; SMS cost and abuse must be monitored.

## Alternatives considered
Email + password for retailers (poor fit for the market), WhatsApp login (later channel).
