# ADR 0013: Host-only cookies and CSRF across tenant subdomains

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
All tenant subdomains share one registrable domain, so browsers treat them as the same site and SameSite cookies do not isolate tenants.

## Decision
Refresh token in host-only `__Host-rt` (HttpOnly, Secure, SameSite=Strict); access token in memory as Bearer; CSRF double-submit (`__Host-csrf` + `X-CSRF-Token`) plus Origin check; refresh tokens bound to user, tenant and cell; rotation with reuse detection.

## Consequences
A compromised or malicious tenant page cannot use or receive another tenant's session.

## Alternatives considered
Domain-wide cookies (cross-tenant exposure), tokens in localStorage (XSS exposure).
