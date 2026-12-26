| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Head of Engineering |
| **Version** | 1.0 |
| **Last updated** | 2026-12-15 |

# Start Here — Reading Guide for the Development Team

> Welcome to the Distributor Operations Management Platform. This guide tells you **which documents to read, in what order, and what you must understand before writing code**. Read the documents in number order; the "must read" column tells you which ones apply to your role.

---

## 1. The one rule about documents

If two documents disagree, **03 Decision Record wins**. It holds every product and engineering decision (D1–D70), the canonical order state machine, entity states and table list. Report any disagreement you find to the engineering lead — it is a bug in the docs.

## 2. What is in this folder

| No. | Document | What it gives you | Must read | Time |
|---|---|---|---|---|
| 00 | Start Here (this guide) | Reading order and onboarding checklist | Everyone | 10 min |
| 01 | Product Direction | The founder's original product idea: roles, workflow, business model | Everyone | 15 min |
| 02 | Product Requirements (PRD) | Personas, scope, user stories with IDs, business rules, permissions, glossary, success metrics | Everyone | 90 min |
| 03 | Decision Record | The authoritative decisions D1–D70, state machines, canonical tables, scaling stages | Everyone | 45 min |
| 04 | System Architecture | Cells and control plane, security, tenant isolation, offline, globalisation, DR | Everyone | 45 min |
| 05 | Tech Stack | Every runtime, library, tool and service, CI/CD, local setup, repo layout | Everyone | 30 min |
| 06 | Engineering Standards | How we design, code, review, test, secure and operate | Everyone | 45 min |
| 07 | Contributing Guide | The short version of the standards for daily work | Everyone | 10 min |
| 08 | Database Design | ERD, every table, RLS, stock and receivables ledgers, migrations | Backend, Platform | 90 min |
| 09 | API Design | Auth flows, conventions, endpoint catalogue, examples, error codes | Backend, Frontend | 90 min |
| 10 | UX Screen Inventory | Screens per app and role, user flows, offline UX, components | Frontend, Designer, QA | 60 min |
| 11 | Project Plan | Team, sprints 0–9, gates, milestones, risks | Everyone | 30 min |
| 12 | Backlog — Database | Issue-ready tasks by sprint | Backend, Platform | 15 min |
| 13 | Backlog — Backend | Issue-ready tasks by sprint | Backend | 20 min |
| 14 | Backlog — Frontend | Issue-ready tasks by sprint | Frontend | 20 min |
| 15 | Backlog — Platform and QA | Infrastructure, CI/CD, observability and QA tasks | Platform, QA | 15 min |
| 16 | Architecture Decision Records | The 18 ADRs with context and alternatives | Everyone (skim), leads (read) | 30 min |
| 17 | Cost Model | Running cost per stage and per distributor | Leads, Platform | 15 min |

## 3. Reading sequence

### Day 1 — everyone (about 5 hours)
1. **00 Start Here** — this guide.
2. **01 Product Direction** — why the product exists.
3. **02 PRD** — read sections 1–4 fully; skim the business rules; keep the glossary open while reading the rest.
4. **03 Decision Record** — read all of it. Memorise the order state machine (section 3) and entity states (D28); read all four addenda (sections 7–10).
5. **04 System Architecture** — focus on sections 3–5 (cells, session security, tenant context) and 9 (offline).
6. **05 Tech Stack** — know what each tool is for; set up your machine from section 9.
7. **06 Engineering Standards** and **07 Contributing Guide** — these are the rules your pull requests are checked against.
8. **11 Project Plan** — know what your sprint is and which gate comes next.

### Day 2 — by role

| Role | Read in this order | Focus on |
|---|---|---|
| Backend engineer | 08 Database Design → 09 API Design → 13 Backlog Backend → 12 Backlog Database → 16 ADRs | RLS and tenant context, ledgers and locking order, idempotency, error codes, state transitions |
| Frontend engineer | 10 UX Screen Inventory → 09 API Design (sections 1–5 and your endpoints) → 14 Backlog Frontend | Auth/session handling, offline queue, budgets, i18n, permission-aware UI |
| Platform engineer | 05 Tech Stack (sections 7–11) → 08 Database Design (roles, migrations, backups) → 15 Backlog Platform & QA → 17 Cost Model | Portable cell module, CI gates, observability, DR |
| QA engineer | 02 PRD (acceptance criteria, business rules) → 10 UX → 09 API (error codes) → 15 Backlog Platform & QA | Isolation tests, state machine coverage, offline and throttled-network journeys |
| Product designer | 02 PRD → 10 UX Screen Inventory → 04 Architecture section 9 | Field conditions, bilingual content, component inventory |
| Engineering lead | Everything, plus 16 ADRs and 17 Cost Model in full | Gates G1–G4, CODEOWNERS areas |

## 4. Before you write code — self-check

You are ready when you can answer these without looking:

1. Where does the tenant come from on a request, and where must it **never** come from?
2. Name the three layers of tenant isolation. How do background jobs get a tenant context?
3. Why are cookies `__Host-` prefixed and host-only, and what does the CSRF token protect?
4. Walk through the order states from `DRAFT` to `DELIVERED`, including what happens to stock at each step.
5. When is `DELIVERY_RETURN` posted? When is an `INVOICE` receivable entry posted?
6. What puts an order `ON_HOLD`? Who may approve it, and who may not?
7. Why do we never update a row in `stock_movements` or `receivable_entries`?
8. In which order do we lock `stock_balances` rows, and why?
9. What does an `Idempotency-Key` guarantee, and where is it required?
10. What are the performance budgets for the retailer portal and delivery pages?
11. How many approvals does a pull request touching migrations need?
12. What happens to a delivery action recorded while the driver is offline?

## 5. First-week onboarding checklist

- [ ] Read Day 1 documents and your Day 2 role path.
- [ ] Answer the self-check questions with your lead (15-minute chat).
- [ ] Get access: repository, CI, staging, error tracking, dashboards, design files, issue tracker.
- [ ] Set up the local environment (Tech Stack, section 9) and run the app on a `*.localhost` tenant subdomain.
- [ ] Pick a "good first issue" from the current sprint and open your first pull request.
- [ ] Attend the sprint demo with the design-partner distributor.

## 6. Questions and changes

- Questions about requirements → product owner. Questions about design or standards → engineering lead.
- Found a gap or contradiction? Raise it in the team channel and open an issue labelled `docs`.
- Documents change only through pull requests; lasting technical decisions need a new ADR.
