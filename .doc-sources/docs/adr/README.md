# Architecture Decision Records

Accepted ADRs are never edited; a new ADR supersedes an old one. Template: [template.md](template.md).

| ADR | Title |
|---|---|
| [0001](0001-backend-and-frontend-stack.md) | Backend and frontend stack |
| [0002](0002-modular-monolith.md) | Modular monolith per cell |
| [0003](0003-shared-schema-multitenancy-rls.md) | Shared-schema multi-tenancy with row-level security |
| [0004](0004-uuidv7-primary-keys.md) | UUIDv7 primary keys generated in the application |
| [0005](0005-cell-based-architecture.md) | Cell-based architecture with a global control plane |
| [0006](0006-subdomain-per-tenant.md) | Subdomain per tenant |
| [0007](0007-retailer-per-distributor.md) | One retailer account per distributor |
| [0008](0008-append-only-stock-ledger.md) | Append-only stock ledger with balances in the same transaction |
| [0009](0009-transactional-outbox.md) | Transactional outbox for side effects |
| [0010](0010-rest-openapi-contract.md) | REST with OpenAPI as the contract |
| [0011](0011-reference-cloud-and-portability.md) | AWS as reference cloud with portable cells |
| [0012](0012-money-time-localisation.md) | Money, time and localisation |
| [0013](0013-session-cookies-and-csrf.md) | Host-only cookies and CSRF across tenant subdomains |
| [0014](0014-tenant-context-for-jobs.md) | Tenant context for background jobs |
| [0015](0015-retailer-phone-otp.md) | Retailer login by phone and SMS one-time code |
| [0016](0016-receivables-ledger.md) | Minimal receivables ledger and credit check |
| [0017](0017-offline-delivery-pwa.md) | Offline-capable delivery PWA |
| [0018](0018-docs-as-code.md) | Documentation published as PDF from Markdown sources |
