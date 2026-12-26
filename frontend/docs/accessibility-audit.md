# Accessibility audit (FE-9.01)

Status: automated and component-level checks are in the test suites and pass; the manual screen-reader
spot checks below are **not yet executed** (they need a person with the assistive technology).

## What is checked automatically

| Area | Test | What it proves |
|---|---|---|
| Staff app (axe) | `apps/distributor-web/src/a11y.test.tsx` | No axe violations on sign-in screens, the app shell with landmarks and title, a list with rows and the dialog opened from it, the account menu and the phone "More" sheet |
| Staff app states | same file | Empty, server-error (announced, with retry), network-failure (offline, announced) and permission-denied states have no violations |
| Keyboard and focus | `apps/distributor-web/src/keyboard.test.tsx` | Skip link is the first stop and moves to main; dialogs take focus, keep it inside, close with Escape and return focus; the notification bell opens from the keyboard and Escape returns focus; new notifications are announced in a polite live region (not the first count); focus moves to main and the title changes after navigation; toasts are a polite live region |
| Route announcer | `packages/ui/src/hooks/use-route-announcer.test.tsx` | Title comes from the page heading; focus moves to main on navigation, but not when the new screen focuses its own field; waits for lazily rendered headings |
| Global styles | `packages/ui/src/styles/globals.a11y.test.ts` | Looping animation and smooth scrolling stop under `prefers-reduced-motion`; a visible keyboard focus ring exists; the shared stylesheet uses no physical left/right |
| Colour contrast | `packages/ui/src/styles/tokens.contrast.test.ts` | Design-token pairs, including status text on tinted alert backgrounds, meet WCAG AA contrast |
| Retailer portal | `apps/retailer-portal/src/a11y.test.tsx`, `a11y-states.test.tsx` | Same axe and state checks for the portal |
| Touch targets | `apps/*/e2e/touch-targets.spec.ts` (Playwright) | No interactive target under 44 px in the delivery PWA (trip, stop, dialogs, header) and in the portal's main screens; portal focus moves to main after navigation |

## Manual spot checks (to be executed by a person; not yet executed)

Record the result, the date, the device and the tester in the last column.

| # | Platform | Steps | Expected | Result |
|---|---|---|---|---|
| 1 | NVDA + Firefox or Chrome (Windows) | Open the staff app sign-in; tab through; submit empty | Fields are announced with labels; the error is read out and linked to its field | not yet executed |
| 2 | NVDA | Orders list: open an order, open and close a dialog | Table headers announced; dialog title announced on open; focus returns to the opener on close | not yet executed |
| 3 | NVDA | Trigger a toast (e.g. save a record) and receive a notification | Toast read politely once; bell count change announced without stealing focus | not yet executed |
| 4 | VoiceOver + Safari (iOS) | Portal: sign in by phone and OTP, browse catalogue, add to cart, check out | Every control has a name; the bottom bar is reachable; the OTP field is announced as one-time code | not yet executed |
| 5 | TalkBack + Chrome (Android) | Delivery PWA: open the trip, confirm a delivery, record a short delivery, go offline | Stops and actions have names; the offline banner is announced; 44 px targets are reachable by swipe | not yet executed |
| 6 | Any, Bangla locale | Repeat 1 and 4 with the Bangla language | Screen reader reads Bangla strings; no clipped text at 200% zoom | not yet executed |
| 7 | Keyboard only, desktop | Complete an order approval and a payment verification | Every step reachable; focus always visible; no keyboard trap | not yet executed |
| 8 | Browser zoom 200% and 400% | Staff app orders page and portal checkout | No horizontal scroll for text content, nothing overlapping | not yet executed |

## Known limits

* axe finds roughly a third of accessibility problems; the manual checks above are required before the pilot.
* The tests run in jsdom, which has no layout. Contrast of the real rendered pages and target sizes are covered by the Lighthouse run and the Playwright touch-target tests, not by jsdom.
* Lighthouse accessibility scores (local run, 2026-12-22, mobile, three runs each): staff login 99, portal login 100. Only the two sign-in pages were measured.
