# Frontend

pnpm workspace for the two web apps of the distributor platform.

| Path                   | What                                                                                                                                                      | Dev URL                           |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| `apps/distributor-web` | Staff app (desktop first, works on tablet and phone)                                                                                                      | `http://demo.app.localhost:5173`  |
| `apps/retailer-portal` | Retailer portal (phone first)                                                                                                                             | `http://demo.shop.localhost:5174` |
| `packages/api-client`  | orval-generated client + TanStack Query hooks from `backend/src/main/resources/openapi/api-v1.yaml`; fetch mutator, auth session, Problem Details helpers | —                                 |
| `packages/ui`          | shadcn/ui-style components (Radix + Tailwind 4), design tokens, i18n setup and shared en/bn messages, Intl formatters, error mapping, OTP forms           | —                                 |
| `packages/config`      | Shared tsconfig, ESLint flat config (with the logical-properties rule), Prettier                                                                          | —                                 |

## Prerequisites

- Node 24 (`nvm use 24`) and pnpm 10 through Corepack (`corepack pnpm …`, or `corepack enable` once).
- The backend on `http://localhost:8080` for anything beyond the login screens (see the repository root README / `docker-compose.yml`).

## Commands

Run from `frontend/`:

```bash
corepack pnpm install          # install the workspace
corepack pnpm dev:web          # staff app on :5173
corepack pnpm dev:portal       # retailer portal on :5174
corepack pnpm -r typecheck     # tsc --noEmit in every package
corepack pnpm -r lint          # ESLint (typescript-eslint type-aware, react-hooks, jsx-a11y), 0 warnings
corepack pnpm -r test          # Vitest + Testing Library + MSW
corepack pnpm -r build         # production builds (apps/*/dist)
corepack pnpm format           # Prettier
corepack pnpm generate         # regenerate packages/api-client/src/generated from the OpenAPI contract
corepack pnpm check:api-drift  # regenerate and fail when the committed client differs from the contract
corepack pnpm storybook        # component workshop for packages/ui on :6006 (a11y panel included)
corepack pnpm -r build-storybook  # static Storybook (packages/ui/storybook-static, git-ignored)
```

## API contract drift check

`corepack pnpm check:api-drift` (`scripts/check-api-drift.mjs`) snapshots the hashes of every file in
`packages/api-client/src/generated`, runs `pnpm generate` against
`backend/src/main/resources/openapi/api-v1.yaml`, and compares. If anything was added, removed or
changed it lists the files and exits with 1: run `corepack pnpm generate`, review and commit the
result. Run it in CI after checkout, and locally whenever the backend contract changes. It also fails
when someone edited a generated file by hand.

Orval is configured (`packages/api-client/orval.config.ts`) to generate `useXxxInfinite` hooks for
every operation that uses the shared `Cursor` parameter, so every list operation gets cursor
pagination hooks automatically when the contract adds one.

## Storybook and accessibility checks

`packages/ui` has Storybook 9 with `@storybook/addon-a11y` (axe-core runs in the Accessibility panel and
`a11y.test: 'error'` is set in `.storybook/preview.tsx`). Stories exist for the DataTable (loading, empty,
error, rows, cards on phones), form building blocks, dialogs and sheets, and the shared states; the
toolbar has an English/Bangla switch.

The a11y gate that runs in CI is not the browser test runner of Storybook (it needs a Playwright
browser download). Instead `packages/ui/src/stories.a11y.test.tsx` loads every story through
`composeStories` and runs `vitest-axe` on the rendered output, in English and Bangla. It runs with
`corepack pnpm -r test` and needs no browser. A negative test proves it catches an unlabelled button
and input. What it cannot check: colour contrast (jsdom has no layout engine), so contrast is only
covered by the axe panel in Storybook and by the design tokens being picked for AA contrast.
`corepack pnpm -r build-storybook` must also pass.

## Shared patterns (Sprint 2)

All master-data screens in `apps/distributor-web/src/features/master` and `features/settings` use the
same building blocks, so a new screen is mostly wiring:

- **`DataTable` + `useListState` + `ListToolbar`** (`packages/ui/src/data-table`): filters, sort and
  search live in the URL (`?q=&sort=&status=`), so links and the back button work. Changing a filter
  drops the cursor (the API answers `400 INVALID_CURSOR` for a cursor used with other filters), "Load
  more" follows `nextCursor`. Loading skeleton, empty state, error with retry, row actions menu, and a
  card layout on phones. Not implemented: virtualised rows and keyboard row navigation.
- **Forms**: `FormSection`, `FormActions`, `CheckboxGroup`, `DecimalInput`, `FormDialog`, `FormSheet`
  in `packages/ui`; `TextField`, `SelectField`, `DecimalField`, `CheckboxRow` bound to React Hook Form in
  `features/master/form-fields.tsx`.
- **Edit forms and the 412 prompt**: `useVersionedForm` (`src/lib/versioned-form.tsx`) sends only the
  changed fields (JSON Merge Patch) with `If-Match: "<version>"`. On `412 VERSION_CONFLICT` it loads the
  latest record and shows `ConflictDialog` with the changed fields side by side ("Your edit" and "Saved
  now"). "Reload latest" discards the edits; "Keep my edits" keeps only the fields the user changed on
  top of the latest version. Every edit form uses it (categories, warehouses, products and units,
  routes, retailers, price lists, discount rules, tax rates, tenant settings).
- **Money and percentages**: the API uses integer minor units and basis points. Never use floats:
  `decimalToMinor` / `minorToDecimal` / `percentToBps` / `bpsToPercent` (`packages/ui/src/lib/decimal.ts`,
  BigInt based) convert exactly with the tenant currency exponent (BDT 2, JPY 0, KWD 3). Screens use
  `useTenantMoney()`. Inputs accept Bengali digits and thousands separators and reject extra decimals.
- **Archive and refusal**: `ArchiveDialog` turns a 409/422 refusal (`CATEGORY_IN_USE`,
  `WAREHOUSE_HAS_STOCK`, ...) into a blocking message that says why.
- **Navigation**: `layout/nav-items.ts` holds the groups (master data, business settings, users and
  access, system) and their permissions; entries without permission are hidden. Phones get Home plus the
  busiest screens in the bottom bar and "More" with everything.

### Sprint 2 routes (distributor-web, all lazy)

`/master/categories`, `/master/products[/new|/:id]`, `/master/warehouses`, `/master/routes[/new|/:id]`,
`/master/retailers[/new|/:id]`, `/master/price-lists[/:id]`, `/master/discount-rules[/new|/:id]`,
`/master/imports[/:id]`, `/settings/general|ordering|portal|tax`.

### CSV import (FE-2.04)

`/master/imports` uploads a CSV (`POST /imports/{type}` with a new `Idempotency-Key` UUID for every
attempt), lists the history, and downloads the CSV template. `/master/imports/:id` polls
`GET /imports/{id}` after 1 s, 2 s, 5 s and then every 5 s until COMPLETED, FAILED or CANCELLED;
QUEUED and VALIDATING jobs can be cancelled. FAILED shows the first 20 rows of the error report in a
table and a download of the full report. The UI says that an import is all-or-nothing. Needs
`imports.catalogue`.

## Open the app on a tenant host

The tenant comes from the host name, exactly as in production (`{tenant}.app.example.com`).
Browsers resolve every `*.localhost` name to `127.0.0.1`, so no `/etc/hosts` change is needed:

1. Start the backend on port 8080 and make sure a tenant with slug `demo` exists (seed data).
2. `corepack pnpm dev:web`, then open **http://demo.app.localhost:5173**.
   Another tenant is just another subdomain: `http://acme.app.localhost:5173`.
3. Retailer portal: `corepack pnpm dev:portal`, then open **http://demo.shop.localhost:5174**.
4. Version/health page (no sign-in needed): `http://demo.app.localhost:5173/health`.

How it works:

- Vite accepts only `*.app.localhost` (staff) and `*.shop.localhost` (portal) hosts (`server.allowedHosts`).
- `/api` is proxied to `http://localhost:8080` **keeping the original `Host` header** (no `changeOrigin`),
  so the backend resolves the tenant from `Host`. Point the proxy elsewhere with
  `API_PROXY_TARGET=http://host:port corepack pnpm dev:web`.
- SPA and API share one origin, so the host-only `__Host-rt` (HttpOnly refresh token) and
  `__Host-csrf` cookies work. Chromium and Firefox treat `http://*.localhost` as a secure context and
  accept `Secure` cookies there; Safari may not, so use Chrome or Firefox locally.
- Opening plain `http://localhost:5173` shows a notice asking for a tenant address.

## Rules worth knowing

- **API calls only through the generated client** (`@distributor/api-client`). The fetch mutator
  (`packages/api-client/src/http/fetcher.ts`) is the one place that calls `fetch`: it adds the bearer
  token, `X-CSRF-Token` on mutations, `Accept-Language`, refreshes once on `401 AUTH_TOKEN_EXPIRED`, and
  throws `ApiError` with the Problem Details. Never edit `src/generated`; change the contract and run
  `corepack pnpm generate`.
- **Sessions** (`packages/api-client/src/auth/session.ts`): the access token lives in memory only;
  silent refresh on page load, proactive refresh 60 s before expiry, one refresh in flight
  (Web Locks across tabs), BroadcastChannel to share refreshed tokens and sign-outs between tabs.
- **Query keys include the tenant**: an orval `queryOptions` mutator prefixes every generated key with
  the tenant slug. Invalidate with `invalidateApiPath(queryClient, '/api/v1/users')`.
- **Errors**: `useProblemHandler()` maps `errors[].pointer` to form fields and other codes to inline
  form errors or toasts; every code of API design §8.1–8.2 has an English and a Bangla message
  (`packages/ui/src/i18n/messages/*.json`); unknown codes fall back by HTTP status.
- **Permissions**: `usePermission('users.read')`, `<Can>` and `<RequirePermission>` read `GET /me`
  permissions. They are hints; the API decides.
- **Styling**: Tailwind 4 with design tokens (`packages/ui/src/styles/tokens.css`). Logical properties
  only (`ms-`/`me-`, `ps-`/`pe-`, `start-`/`end-`, `text-start`); the ESLint rule
  `logical/no-physical-classes` rejects `ml-`, `pr-`, `left-`, `text-right`, …
- **i18n**: every string in `en.json` and `bn.json` (ICU MessageFormat); tests fail when a key is
  missing in one language. Format numbers, money and dates with `useFormatters()`.
- **Forms**: React Hook Form + Zod (messages are i18n keys).

## Git hooks

`lefthook.yml` runs lint-staged (ESLint + Prettier) on commit and typecheck + tests on push. The
repository has no git yet: once it does, run `corepack pnpm hooks:install` (or reference this file
from a root `lefthook.yml` with `extends`).
