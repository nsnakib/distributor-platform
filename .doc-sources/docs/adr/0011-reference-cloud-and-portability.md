# ADR 0011: AWS as reference cloud with portable cells

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
We need managed infrastructure now but may have to host in countries without AWS regions.

## Decision
AWS is the reference provider (launch region ap-south-1, provisional). Inside a cell only portable building blocks are used: containers, PostgreSQL, S3-compatible storage, Redis. Edge and control-plane services may be AWS-specific.

## Consequences
A cell can be rebuilt on another provider by swapping infrastructure modules.

## Alternatives considered
Deep use of AWS-only services inside cells (lock-in conflicts with residency needs).
