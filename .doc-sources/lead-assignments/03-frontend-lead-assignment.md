| | |
|---|---|
| **Status** | Issued |
| **From** | Development Team Lead |
| **To** | Frontend Lead (works with the Product Designer) |
| **Version** | 1.0 |
| **Date** | 2026-12-16 |

# Assignment — Frontend Lead

> You own the **two web apps** — `distributor-web` (staff, desktop/tablet/phone) and `retailer-portal` (mobile-first PWA) — including the **offline-capable delivery PWA**, the shared design system, internationalisation (English and Bangla) and frontend quality: accessibility, performance budgets and end-to-end journeys. The people who use your screens are warehouse staff on tablets, drivers on low-end phones with patchy networks, and shop owners who have never used business software — speed and clarity matter more than decoration.

---

## 1. What you own

**You own**
- The `frontend/` pnpm workspace: both apps and the shared packages (`ui`, `api-client`, `config`).
- All `FE-*` tasks (42).
- Design system implementation (tokens, shadcn/ui components, Storybook), working with the Product Designer.
- Auth handling in the browser: in-memory access token, silent refresh, `X-CSRF-Token`, permission-aware UI (D12).
- The delivery PWA offline queue and sync UX (D9, D59), sales-rep draft autosave (D47).
- English and Bangla UI text (both at launch, D37); RTL-ready logical CSS.
- Frontend quality gates and field tests: PQ-5.01 (tablet picking usability), PQ-6.01 (offline/throttled profiles and driver field test), PQ-8.01 (Lighthouse budgets, low-end Android testing) — together with the QA Engineer.

**You do not own** (but you review): the API contract (Backend Lead; you join the contract review on sprint day 2), visual designs (Product Designer; you sign them off for feasibility).

## 2. Read first (handoff package)

| Priority | Document | Focus |
|---|---|---|
| 1 | **10 UX Screen Inventory** | All of it — screens, flows, offline UX, components, error-message mapping |
| 2 | 09 API Design | Sections 1–5 (auth, conventions, errors), section 8 (error codes), and the endpoints for each sprint |
| 3 | 03 Decision Record | D2, D9, D12, D17, D21, D37, D46–D51, D59 |
| 4 | 06 Engineering Standards | Section 6 (frontend), section 7 (testing) |
| 5 | 04 System Architecture | Sections 4 (sessions) and 9 (field conditions) |
| 6 | 02 PRD | Personas and acceptance criteria for your screens |
| 7 | 14 Backlog — Frontend | Your task list |

## 3. Sprint-by-sprint assignments

You build against **MSW mocks generated from the OpenAPI spec** from sprint day 3, and switch to the real API on staging when it lands (target sprint day 8). Designs for sprint N+1 arrive from the Product Designer by the end of sprint N.

| Sprint (weeks) | Tasks | Deliverable | Depends on |
|---|---|---|---|
| **0** (1–2) | FE-0.01 – FE-0.06 | Workspace, both app shells, design tokens, routing and Query setup, i18n (EN/BN), `*.localhost` subdomains with API proxy, version page | Backend: version endpoint (day 5) |
| **1** (3–4) | FE-1.01 – FE-1.04 | Staff login (email or phone OTP), reset, invitation; auth module with silent refresh and CSRF; route guards; users and roles; error mapping | Backend: auth contract (day 3) |
| **2** (5–6) | FE-2.01 – FE-2.04 | Generated client with drift check; DataTable, forms, dialogs, Storybook + axe; all master-data screens; CSV import flow; 412 conflict prompt | Backend: master-data endpoints; DBMS: import error format |
| **3** (7–8) | FE-3.01 – FE-3.05 | Order list/detail/timeline; mobile-first create order with scheme preview and draft autosave; reduce-to-available; hold review queue; opening-balance import | Backend: order endpoints (day 3) |
| **4** (9–10) | FE-4.01 – FE-4.03 | Stock overview and ledger; receipts; adjustment queue; cycle counts; opening-stock import | Backend: stock endpoints |
| **5** (11–12) | FE-5.01 – FE-5.03; **PQ-5.01** | Tablet picking with barcode input; packing; cancellation after picking; dispatch board; usability test with design-partner warehouse staff | Backend: warehouse/dispatch endpoints |
| **6** (13–14) | FE-6.01 – FE-6.05; **PQ-6.01** | **Delivery PWA** with offline queue (Dexie), sync indicator, conflict notices; delivery actions CONFIRM/FAIL/RETURN/COLLECT; trip check-in; returns; offline/throttled Playwright; field test with drivers | Backend: sync contract by **day 2** |
| **7** (15–16) | FE-7.01 – FE-7.04 | Receivables, payments and verification; audit viewer; discrepancies; owner dashboard; notification settings; onboarding wizard | Backend: receivables/audit/dashboard endpoints |
| **8** (17–18) | FE-8.01 – FE-8.05; **PQ-8.01** | Retailer portal: OTP login, catalogue, cart, checkout, tracking, balance, payment reference, returns; PWA install; budgets in Lighthouse CI; low-end Android testing | Backend: portal endpoints (day 3) |
| **9** (19–20) | FE-9.01 – FE-9.03 | Accessibility audit and fixes; CSP and headers; Web Vitals dashboard; device matrix check | **Gate G4** |

## 4. Quality bars you are accountable for

| Bar | Target |
|---|---|
| Performance (D17, D47) | Staff desktop LCP < 2.5 s. Portal, delivery and sales-rep pages LCP < 3 s on fast 3G; initial JS < 170 KB (portal) and < 150 KB (delivery); INP < 200 ms; CLS < 0.1 |
| Accessibility | WCAG 2.2 AA; axe clean in CI and Storybook; touch targets ≥ 44 px on tablet/phone screens |
| Offline | No delivery action is ever lost; queued actions visible; conflicts explained in plain language |
| Security | Tokens never in storage; CSRF header on cookie-authenticated calls; strict CSP; UI permissions are hints only |
| Language | Every string in EN and BN message files; no hard-coded currency, date format or country |
| UX states | Loading, empty, error, offline and permission-denied states on every data screen |
| Contract | Only the generated API client; CI fails on client drift |

## 5. Interfaces with other leads

| With | You provide | You need |
|---|---|---|
| Backend Lead | Contract feedback on sprint day 2; early reports of contract mismatches | OpenAPI changes by day 3; endpoints on staging by day 8; sync contract by Sprint 6 day 2 |
| DBMS Lead | Data scenarios needed for demos (e.g. large catalogues, many routes) | Realistic staging seed data |
| Product Designer | Feasibility sign-off; component inventory in Storybook | Designs for sprint N+1 by end of sprint N; EN/BN copy |
| QA Engineer | Stable test ids; Playwright journeys for critical flows | Exploratory test findings per sprint |

## 6. Risks you own

| Risk | Your mitigation |
|---|---|
| Offline delivery loses or duplicates actions | Idempotency key per action; queue cannot be cleared by the user; tests that kill the network mid-sync; field test with drivers |
| Bundle size breaks the low-end phone budget | size-limit in CI from Sprint 0; code-split routes; lazy-load charts |
| Designs arrive late | Build with shadcn defaults behind the design tokens; restyle when designs land |
| Bangla text breaks layouts | Test both languages in Storybook and Playwright from Sprint 0 |
| Silent refresh races (multiple tabs) | Single in-flight refresh; tests with parallel requests |

## 7. Your first five days

1. Read the documents in section 2; log gaps in doc 10 as `docs` issues.
2. Confirm or challenge this assignment by **day 3**.
3. Day 1–3: FE-0.01 – FE-0.04 (workspace, shells, tokens, routing).
4. Day 4: joint docs review; agree the Sprint 1 auth contract with the Backend Lead.
5. Day 5: FE-0.05 and FE-0.06 — both apps show the API version on a `demo.app.localhost` subdomain.

## 8. Reporting

- Daily stand-up: progress, blockers.
- Lead sync (Monday/Thursday): sprint risk status, design readiness for the next sprint, budget status.
- End of each sprint: short note — screens delivered, budget and accessibility results, open UX issues.
