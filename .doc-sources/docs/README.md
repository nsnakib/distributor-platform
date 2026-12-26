# Documentation

Documentation for the Distributor Operations Management Platform. All documents are published as PDF and carry a status header; their Markdown sources live in `.doc-sources/` ([ADR 0018](adr/0018-docs-as-code.md)). The numbered handoff copy for the development team is in `development-team-docs/` — start with its reading guide. Where documents disagree, the [decision record](reviews/2026-12-15-cto-review-resolution.md) wins until the document is fixed.

## Start here

| If you are… | Read |
|---|---|
| New to the product | [PRD](product/prd.md) → [System Architecture](architecture/system-architecture.md) |
| A backend engineer | [Database Design](architecture/database-design.md), [API Design](architecture/api-design.md), [Engineering Standards](engineering/engineering-standards.md) |
| A frontend engineer or designer | [UX Screen Inventory](design/ux-screen-inventory.md), [API Design](architecture/api-design.md), [Engineering Standards](engineering/engineering-standards.md) |
| Planning or tracking work | [Project Plan](planning/project-plan.md), [Backlog](planning/backlog/) |
| Running the platform | [Tech Stack](architecture/tech-stack.md), [Cost Model](operations/cost-model.md) |

## Index

| Area | Document | Status |
|---|---|---|
| Product | [Original product direction (PDF)](../distributor_platform_user_roles.pdf) | Source |
| Product | [Product Requirements Document](product/prd.md) | Approved for MVP |
| Architecture | [System Architecture and Global Scalability](architecture/system-architecture.md) | Approved for MVP |
| Architecture | [Tech Stack](architecture/tech-stack.md) | Approved for MVP |
| Architecture | [Database Design](architecture/database-design.md) | Approved for MVP |
| Architecture | [API Design](architecture/api-design.md) | Approved for MVP |
| Architecture | [Decision records (ADRs)](adr/README.md) | 18 accepted |
| Design | [UX Screen Inventory and User Flows](design/ux-screen-inventory.md) | Approved for MVP |
| Engineering | [Engineering Standards](engineering/engineering-standards.md) | Approved for MVP |
| Planning | [Project Plan](planning/project-plan.md) | Approved for MVP |
| Planning | Backlog: [database](planning/backlog/database.md) · [backend](planning/backlog/backend.md) · [frontend](planning/backlog/frontend.md) · [platform & QA](planning/backlog/platform-qa.md) | Ready to import |
| Operations | [Cost Model](operations/cost-model.md) | Draft — estimates |
| Reviews | [CTO review resolution and canonical decisions](reviews/2026-12-15-cto-review-resolution.md) | Authoritative |

## Conventions

- Every document starts with a header table: Status, Owner, Version, Last updated; significant changes get a change-log line.
- To change a document, edit its Markdown source in `.doc-sources/` in the same pull request as the code it describes, then regenerate the PDFs.
- Diagrams use Mermaid and are rendered into the PDFs.
- Tool versions are pinned in build files, not in documents.
