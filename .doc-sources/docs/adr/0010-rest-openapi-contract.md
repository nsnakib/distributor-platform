# ADR 0010: REST with OpenAPI as the contract

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Two web apps now and an Android app later consume the same API.

## Decision
REST + JSON under /api/v1. The OpenAPI spec is the contract, reviewed in pull requests; the TypeScript client is generated (orval); CI blocks breaking changes.

## Consequences
Typed clients and safe evolution; additive changes only within v1.

## Alternatives considered
GraphQL (more complex caching and authorisation for little gain here).
