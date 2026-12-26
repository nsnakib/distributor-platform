# ADR 0018: Documentation published as PDF from Markdown sources

- **Status:** Accepted
- **Date:** 2026-12-15
- **Deciders:** Head of Engineering, Engineering Lead

## Context
Generated PDFs could not be reviewed in pull requests and task lists drifted from the plan.

## Decision
Documents are published and distributed as PDF (docs/ and the development-team-docs/ handoff folder). Each PDF is generated from a Markdown source in .doc-sources/, which is what gets reviewed in pull requests; diagrams are Mermaid. Backlogs move into GitHub Projects when the repository is created. Tool versions are pinned in build files, not docs.

## Consequences
Readers get consistent PDFs; sources still change with the code they describe.

## Alternatives considered
PDF or wiki documentation (drifts, not reviewed).
