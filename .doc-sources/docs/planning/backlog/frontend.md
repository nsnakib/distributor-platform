| | |
|---|---|
| **Status** | Approved for MVP |
| **Owner** | Frontend Engineer |
| **Version** | 2.0 |
| **Last updated** | 2026-12-15 |

# Frontend Backlog

> Issue-ready backlog. Each item becomes one GitHub issue when the repository is created (title = ID + text; labels: `frontend`, `sprint-N`). IDs read `FE-<sprint>.<n>` and line up with the [Project Plan](../project-plan.md). Decisions referenced as Dxx are in the [decision record](../../reviews/2026-12-15-cto-review-resolution.md).

## Sprint 0 — Foundations

- [ ] **FE-0.01** pnpm workspace: `apps/distributor-web`, `apps/retailer-portal`, `packages/ui`, `packages/api-client`, `packages/config`.
- [ ] **FE-0.02** Vite + React + TypeScript strict; ESLint, Prettier, Lefthook.
- [ ] **FE-0.03** Tailwind + shadcn/ui with design tokens; logical properties only.
- [ ] **FE-0.04** React Router (lazy), TanStack Query; app shell, error boundary, 404, toasts.
- [ ] **FE-0.05** i18n: English and Bangla message files; Intl formatters.
- [ ] **FE-0.06** `*.localhost` tenant subdomains with `/api` proxy; version/health page.

## Sprint 1 — Identity, tenancy, sessions

- [ ] **FE-1.01** Staff login (email + password or phone + OTP, D46), forgot/reset password, accept invitation.
- [ ] **FE-1.02** Auth module: in-memory access token, silent refresh, single in-flight refresh, `X-CSRF-Token` header, logout everywhere.
- [ ] **FE-1.03** Permission hook and route guards; users and roles screens.
- [ ] **FE-1.04** Problem Details → field errors and toasts; translated error codes.

## Sprint 2 — Master data and imports

- [ ] **FE-2.01** orval client + Query hooks with drift check in CI.
- [ ] **FE-2.02** DataTable (cursor pagination, URL-synced filters/sort), form, dialog, side-sheet patterns; Storybook + axe.
- [ ] **FE-2.03** Screens: categories, products (barcode, units, tax category), tax rates, warehouses, routes and assignments, retailers, price lists, discount rules, tenant settings.
- [ ] **FE-2.04** CSV import flow (upload, progress, error report); 412 conflict prompt.

## Sprint 3 — Pricing, orders, receivables core

- [ ] **FE-3.01** Order list (status tabs, saved views), order detail with timeline and allowed actions.
- [ ] **FE-3.02** Create order (mobile-first for sales reps, draft autosave to IndexedDB, D47): route → retailer, product search/barcode, units, scheme and free-goods preview, discount cap feedback, Idempotency-Key.
- [ ] **FE-3.03** "Reduce to available" on STOCK_INSUFFICIENT (D21).
- [ ] **FE-3.04** Review queue for ON_HOLD (reasons incl. credit, discount, POSSIBLE_DUPLICATE); no self-approval (D35).
- [ ] **FE-3.05** Opening balances import screen (pre-go-live only).

## Sprint 4 — Inventory ledger

- [ ] **FE-4.01** Stock overview per warehouse; product ledger view.
- [ ] **FE-4.02** Goods receipt; adjustment request and approval queue.
- [ ] **FE-4.03** Cycle count screen (D30); opening stock import (pre-go-live).

## Sprint 5 — Warehouse and dispatch

- [ ] **FE-5.01** Warehouse work queue; tablet picking screen (large targets, barcode input, short-pick reason); packing.
- [ ] **FE-5.02** Cancellation after picking (Warehouse manager).
- [ ] **FE-5.03** Dispatch board by trip (route, driver, orders).

## Sprint 6 — Delivery (offline) and returns

- [ ] **FE-6.01** Delivery PWA: my trip, stop list, cached data, offline action queue (Dexie), sync indicator, conflict notices.
- [ ] **FE-6.02** Confirm delivered/short quantities, fail with reason, record return (GOOD/DAMAGED), collect cash/cheque.
- [ ] **FE-6.03** Trip check-in screen for Warehouse manager (returned counts, discrepancies).
- [ ] **FE-6.04** Returns list and approval/receipt.
- [ ] **FE-6.05** Playwright journeys with offline and throttled 3G.

## Sprint 7 — Receivables, control, onboarding

- [ ] **FE-7.01** Retailer balances and statement; record payment; verify pending payments and field collections; receivable adjustments (Owner approval).
- [ ] **FE-7.02** Audit log viewer (filters, before/after diff); discrepancies.
- [ ] **FE-7.03** Owner dashboard (KPI tiles, charts lazy-loaded); notification settings incl. dispatch SMS.
- [ ] **FE-7.04** Onboarding wizard and go-live checklist.

## Sprint 8 — Retailer portal

- [ ] **FE-8.01** Retailer phone + OTP login (resend countdown, attempts feedback).
- [ ] **FE-8.02** Catalogue (search, categories, prices, availability hints, schemes), cart, checkout with reduce-to-available, confirmation.
- [ ] **FE-8.03** Order history and tracking; balance and statement (if enabled); submit payment reference; return request.
- [ ] **FE-8.04** PWA manifest/install; budgets: initial JS < 170 KB, LCP < 3 s on fast 3G (D17).
- [ ] **FE-8.05** Playwright mobile journey: browse → cart → order → track.

## Sprint 9 — Hardening and launch

- [ ] **FE-9.01** Accessibility audit (keyboard, screen reader spot checks) and fixes; all UX states reviewed.
- [ ] **FE-9.02** CSP and security headers; Lighthouse CI; RUM dashboard for Web Vitals.
- [ ] **FE-9.03** Device matrix check (low-end Android, iOS Safari, tablet, desktop browsers).

## Definition of done

- TypeScript strict, lint, tests and size budgets green.
- Generated API client only; server state in TanStack Query; filters in the URL.
- Loading, empty, error, offline and permission-denied states; axe clean; English and Bangla strings.
- Works on target devices; component tests; Playwright for critical journeys; deployed to staging.
