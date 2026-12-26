# ADR 0002: Modular monolith per cell

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
The product has clear domains (orders, inventory, warehouse, delivery, receivables) but a small team and an early product.

## Decision
One deployable backend per cell, organised as modules with api / application / domain / infrastructure layers. Modules talk only through public application interfaces or domain events. Boundaries enforced by ArchUnit.

## Consequences
Simple operations and strong transactions across modules. A module can be extracted later if its load profile differs.

## Alternatives considered
Microservices from day one (operational overhead and distributed transactions without evidence of need).
