# ADR 0001: Backend and frontend stack

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
We need a stack that is reliable for transactional business software, has a large hiring pool, and suits a team that already knows Java and React.

## Decision
Backend: Java 25 (LTS) with Spring Boot 4, Gradle, PostgreSQL 18. Frontends: React + TypeScript (strict) with Vite, TanStack Query, Tailwind and shadcn/ui.

## Consequences
Mature security, transactions and scheduling; large ecosystem. Two languages across the stack (Java and TypeScript), bridged by an OpenAPI-generated client.

## Alternatives considered
Quarkus (smaller ecosystem; its startup and memory advantages do not matter for one API per cell). NestJS (would add a second backend language for a Java team).
