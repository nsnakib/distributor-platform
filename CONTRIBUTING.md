# Contributing

The full rules are in the [Engineering Standards](docs/engineering/engineering-standards.md). This page is the short version.

## Before you code
- Pick an issue from the current sprint. Check it is **ready**: acceptance criteria in the [PRD](docs/product/prd.md), UX available for UI work.
- Work over 3 days, a new table, a public API change or anything security-relevant needs a short **design doc**, reviewed before coding. Lasting decisions become an [ADR](docs/adr/template.md).

## Branches and commits
- Trunk-based: branch from `main`, keep branches under 2 days, rebase before merging.
- [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `refactor:`, `docs:`, `test:`, `chore:`.
- Pull requests are squash-merged.

## Pull requests
- Keep them under ~400 changed lines. Describe what, why and how you tested; add screenshots for UI.
- Tick the security checklist in the PR template.
- Approvals: 1 for most changes; **2 from CODEOWNERS** for auth, tenancy, RLS, migrations, stock and receivables code (teams under 4 engineers: 1 approval + checklist).
- All quality gates must be green: build, tests, tenant isolation suite, formatting, static analysis, architecture rules, type check, lint, OpenAPI diff, security scans.

## Definition of done
Migration reviewed · OpenAPI updated · permission and isolation tests · unit + integration tests · e2e for user-facing flows · audit entries for state changes · metrics and logs · loading/empty/error/offline states · accessibility checks · docs updated in the same PR · deployed to staging.

## Golden rules
- Never take the tenant from a request body; it comes from the host and token.
- Never update a ledger row; add a new entry.
- Never put secrets, tokens, OTP codes or personal data in logs or code.
- Never break the API or schema for running clients; use expand-and-contract.
