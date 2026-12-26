# Demo video - captioned product tour

A scripted screen recording of the **real** running stack (nothing is mocked), with a caption bar at the
bottom of the screen. No voice-over. Everything lives in this folder; no product code is touched.

Output (after a recording):

| File | What |
|---|---|
| `output/product-tour.webm` / `.mp4` | all chapters joined (7.5 minutes, 1440x810) |
| `output/chapters/NN-name.webm` | one file per chapter (play in file-name order if you do not want the joined file) |
| `captions.txt` | every caption line, in order, grouped by chapter (for narration or translation) |

## Chapters in the video

1. Overview and dashboard (dashboard, Bangla switch, notification bell, setup checklist)
2. The retailer portal on a phone (SMS code login, Bangla, catalogue, cart, two orders, orders list, account)
3. Orders in the office (list, on-hold tab, order detail, history, approve if held)
4. Warehouse picking (pick queue, one deliberate short pick, discrepancy list)
5. Dispatch and delivery (plan trip, assign driver, dispatch, driver app on a phone, confirm delivery, cash collection, offline delivery that syncs, trip returned)
6. Money (receivables, verify the driver's cash, record a bank payment, statement, audit log, retailer sees delivered orders, balance and statement)
7. Closing card (honest status: local test data, not yet deployed, load and security testing still to do)

The full caption text is in `captions.txt`.

## How to record

1. Start the stack (as in the project docs): database containers (`docker ps` should show
   `distributor-postgres-1`, `distributor-sms-sink-1`, `distributor-mailpit-1`), the backend on :8080,
   the staff dev server on :5173 (`demo.app.localhost`) and the portal dev server on :5174 (`demo.shop.localhost`).
2. Seed the demo tenant once (only works on a fresh `demo` tenant; a second run reports duplicates and stops):
   `python3 demo-video/seed_demo_data.py`
3. Record (Node 24 and the Playwright that is already installed in `frontend/`):

   ```bash
   source ~/.nvm/nvm.sh && nvm use 24
   node demo-video/record-demo.mjs                 # all chapters, real reading speed (about 10 minutes of wall time; joining takes about 6 more)
   CHAPTERS=5,6,7 node demo-video/record-demo.mjs  # only some chapters (uses ids stored in output/state.json)
   FAST=1 node demo-video/record-demo.mjs          # dry run with short pauses, to check the script still works
   ```
4. Join the chapters: `demo-video/join-video.sh` (needs an ffmpeg with libx264 + libvpx; by default it uses the static
   ffmpeg that ships with the Kilo Code VS Code extension, override with `FFMPEG=/path/to/ffmpeg`).
5. Check the result: `demo-video/sheet.sh output/product-tour.webm out.png 4 4` makes a contact sheet of frames.

## Things to know

* **Each take creates fresh orders**, so re-takes work. Stock is plentiful (60 cases per product). The second order
  uses a random piece quantity: an identical repeat order is correctly held as a *possible duplicate*; the script also
  approves a held order if it ever happens.
* **Data accumulates** in the demo tenant (invoices, payments, trips). Balances in the video therefore include earlier
  takes. For a pristine take, use a freshly created tenant and re-seed.
* **SMS login codes are rate limited by the platform**: 3 per phone per 15 minutes and 10 per phone per day. A full
  take uses 1 code for the retailer phone and 1 for the driver phone. For debugging only, `REUSE_PORTAL=1` reuses the
  retailer's saved browser session instead of requesting a new code (the login scene is then skipped).
* The driver phone is one login for the whole take. Trips left open by older takes would show in the driver's list;
  the script finishes its own trip with "Back at warehouse" so the list stays clean.
* Phone scenes show the apps inside a phone-shaped frame (an iframe on a host page the script serves itself), so
  the whole tour is a single 1440x810 recording per chapter.
* Wi-Fi loss in the driver scene is simulated with the browser's offline mode (`context.setOffline`).
* The fake mouse pointer and orange highlight ring are drawn by the script so viewers can follow clicks.

## Files

* `record-demo.mjs` - runner (one browser context and one video per chapter, shared state in `output/state.json`)
* `chapters.mjs` - the chapters and their captions
* `lib.mjs` - caption bar, title cards, pointer, phone frame, SMS code reader
* `join-video.sh`, `sheet.sh` - joining and frame contact sheets
* `seed_demo_data.py` - demo catalogue, prices, stock, credit limit
* `output/debug/` - screenshots of any step that failed during a recording
