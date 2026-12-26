# Device matrix (FE-9.03)

Status: the **code-level checks pass** (listed below). **No physical device or cloud device lab has been
used**: every result cell in the matrix is "not yet executed".

## Target devices

| ID | Device class | Browser | Why it matters |
|---|---|---|---|
| D1 | Low-end Android phone, 2 GB RAM, Android 10-14 | Chrome (current) | Delivery staff and many retailers; slow CPU, 3G |
| D2 | iPhone, iOS 16+ | Safari | PWA install, service-worker limits, no `beforeinstallprompt` |
| D3 | Android tablet and iPad, portrait and landscape | Chrome / Safari | Warehouse use |
| D4 | Desktop | Chrome, Edge, Firefox, Safari (latest and latest-2) | Office staff |

## What to check on each device

| Check | D1 | D2 | D3 | D4 |
|---|---|---|---|---|
| Sign-in (email and phone OTP) | not yet executed | not yet executed | not yet executed | not yet executed |
| Delivery PWA install and launch from the home screen | not yet executed | not yet executed | not yet executed | n/a |
| Offline queue: confirm deliveries offline, reconnect, sync | not yet executed | not yet executed | not yet executed | not yet executed |
| Service-worker update shows the new version after a release | not yet executed | not yet executed | not yet executed | not yet executed |
| Geolocation permission prompt and denial path (delivery only) | not yet executed | not yet executed | not yet executed | n/a |
| Photo or camera capture where used | not yet executed | not yet executed | not yet executed | n/a |
| Bangla text renders (no missing glyphs, no clipping) | not yet executed | not yet executed | not yet executed | not yet executed |
| Portal catalogue usable on throttled 3G (target under 5 s) | not yet executed | not yet executed | not yet executed | n/a |
| Landscape and portrait layouts, on-screen keyboard does not hide the submit button | not yet executed | not yet executed | not yet executed | n/a |
| Print / PDF download (statements, exports) | n/a | n/a | not yet executed | not yet executed |

## Verified in code (passing)

| Check | How | Result |
|---|---|---|
| Responsive viewport that does not block pinch-zoom | `device-readiness.test.ts` in both apps | Pass |
| `lang` and `dir` set on the root element | same | Pass |
| Build target es2022 (Chrome 94+, Safari 16+) | same | Pass |
| One external module script, no inline script (CSP `script-src 'self'`) | same, plus `pnpm check:csp` on the built HTML | Pass |
| Touch targets at least 44 px in the delivery PWA and portal main screens | Playwright `touch-targets.spec.ts` | Pass at the last run of the agent; re-run result in the sprint report |
| Logical CSS properties only (right-to-left safe) | `globals.a11y.test.ts` (shared stylesheet) | Pass |
| Mobile Lighthouse, simulated slow 4G with 4x CPU slowdown, three runs, sign-in pages | `pnpm lighthouse` (local run 2026-12-22) | Staff login: performance 91-99, accessibility 99, best practices 96. Portal login: performance 97, accessibility 100, best practices 100. LCP 0.76-3.4 s (staff), 2.6 s (portal). The authenticated screens were not measured |

## How to run the real-device pass

1. Deploy a staging build behind the security headers in `frontend/deploy/`.
2. Take one device per row D1-D4, sign in as a demo tenant, and run the table above.
3. Record pass or fail, the OS and browser versions and a screenshot for each failure in the matrix; open an issue per failure.
