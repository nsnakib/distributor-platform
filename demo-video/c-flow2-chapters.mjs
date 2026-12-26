// Chapters 8-12 of version C ("complete feature tour"): dispatch and delivery, returns, money, control and reports, closing.
// Captions are plain language for a non-technical client. Scenes are driven through the REAL UI; only set-up (users, orders
// moved to PACKED, a few prepared records) uses the API before a scene, and every scene says so in the notes.
import fs from 'node:fs';
import {
  URLS, USERS, PORTAL_PHONES, api, must, listAll, money, loadState, saveState, setDispatchSms, smsMessages, smsCode,
  installSmsLogRoute, sh, typeSafe,
} from './c-flow2-lib.mjs';
import { ensureUsers, ordersForChapter8, ensurePortalUser } from './c-flow2-setup.mjs';

export const chapters = [];

// ----------------------------------------------------------------------------- shared helpers
/** Open the staff app; if the saved session is gone, sign in with the form. */
export async function ensureStaff(E, who) {
  const { page, typeInto, tap, expect } = E;
  await page.goto(URLS.STAFF + '/');
  const welcome = page.getByRole('heading', { name: /Welcome/ });
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await welcome.or(signIn).first().waitFor({ timeout: 30000 });
  if (await signIn.isVisible()) {
    const u = USERS[who];
    await typeInto(page, page.getByRole('textbox', { name: 'Email' }), u.email);
    await typeInto(page, page.getByLabel('Password', { exact: true }), u.password);
    for (let attempt = 0; attempt < 8; attempt++) {
      await tap(page, signIn);
      await welcome.or(page.getByText(/Too many tries/)).first().waitFor({ timeout: 30000 });
      if (await welcome.isVisible()) break;
      await page.waitForTimeout(32000); // sign-in limit shared by every recorder on this laptop: 1 attempt per 30 s
    }
    await expect(welcome).toBeVisible({ timeout: 30000 });
  }
}

/** Store the current user's cookies (they rotate) and sign the browser out WITHOUT logging out on the server. */
async function park(E) {
  const all = (await E.context.storageState()).cookies;
  if (E.cur) E.jar[E.cur] = all;
  const shop = all.filter((c) => c.domain.includes('shop.localhost'));
  if (shop.length) E.jar.portal = shop; // the retailer's refresh cookie rotates: keep the newest
  await E.context.clearCookies();
  await E.page.goto(URLS.STAFF + '/__blank');
  await E.page.evaluate(() => { localStorage.clear(); });
  E.cur = null;
}
function savedCookies(E, who) {
  if (E.jar[who]?.length) return E.jar[who];
  const f = E.sessionFile(who);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).cookies : [];
}
/** Switch the staff browser to another user: restore that user's saved session, or sign in with the form. */
export async function becomeStaff(E, who) {
  if (E.cur !== who) {
    await park(E);
    const cookies = savedCookies(E, who);
    if (cookies.length) await E.context.addCookies(cookies);
    E.cur = who;
  }
  await ensureStaff(E, who);
}

/** Choose an option of a native select the way a viewer can follow: point, then choose. */
async function choose(E, locator, label) {
  await E.point(E.page, locator);
  await locator.selectOption({ label });
}

const OPEN_SETTLE = 800;

/** Search for a retailer in a dialog and choose exactly that one (never the first one that happens to be listed). */
async function pickRetailer(E, dlg, name) {
  const { page, typeInto, point, expect } = E;
  await typeInto(page, dlg.getByRole('searchbox', { name: 'Find a retailer' }), name);
  const select = dlg.getByLabel('Retailer', { exact: true });
  let label;
  await expect.poll(async () => {
    label = (await select.locator('option').allTextContents()).find((t) => t.trim().endsWith(name));
    return Boolean(label);
  }, { timeout: 20000 }).toBe(true);
  await point(page, select);
  await select.selectOption({ label });
}

// ============================================================================= CHAPTER 8
chapters.push({
  n: 8, slug: 'dispatch-delivery', title: 'Dispatch and delivery', startSession: 'warehouse',
  subtitle: 'Plan a trip, hand it to the driver, deliver (even without network), then check everything back in.',
  async setup(state) {
    await ensureUsers();
    await setDispatchSms(true);
    state.ch8 = await ordersForChapter8();
    state.ch8.smsBefore = smsMessages().length;
  },
  async teardown() { await setDispatchSms(false); },
  async run(E) {
    const { page, context, say, tap, point, pause, expect, step, state, save, typeInto, URLS: U } = E;
    const o = state.ch8;
    let tripNo = o.tripNo;
    let app;
    await step('plan', async () => {
      await becomeStaff(E, 'warehouse');
      await say(page, 'It is morning at the warehouse. The orders for Route 1 are picked and packed, ready to go out');
      await E.open('Trips', '/trips');
      await expect(page.getByRole('heading', { name: 'Delivery trips' })).toBeVisible();
      await pause(2500);
      await tap(page, page.getByRole('link', { name: 'Plan a trip' }).first());
      await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
      await say(page, 'The dispatcher plans a trip: choose the route and the driver');
      await choose(E, page.getByLabel('Route'), 'Route 1');
      await choose(E, page.getByLabel('Driver'), 'Dilip Driver');
      await typeInto(page, page.getByLabel('Vehicle note'), 'Van DHA-23-4411');
      await expect(page.getByRole('checkbox').nth(1)).toBeVisible();
      await say(page, 'Only packed orders of that route are offered. Four orders go on this trip: four stops');
      for (const no of [o.full.orderNo, o.partial.orderNo, o.failed.orderNo, o.offline.orderNo]) {
        await tap(page, page.getByRole('listitem').filter({ hasText: no }).getByRole('checkbox'));
      }
      await expect(page.getByText('4 orders selected')).toBeVisible();
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Plan trip' }));
      await expect(page.getByText('Trip planned.').first()).toBeVisible();
      tripNo = (await page.getByRole('heading', { name: /^TR-\d+/ }).first().innerText()).trim();
      state.ch8.tripNo = tripNo;
      save();
      await say(page, `${tripNo} is planned with four stops. Nothing leaves the warehouse until the trip is dispatched`);
      await pause(2500);
    }, { critical: true });

    await step('dispatch', async () => {
      await say(page, 'Dispatch: the orders are now on the road and their stock leaves the warehouse. The shops are told by SMS');
      await tap(page, page.getByRole('button', { name: 'Dispatch', exact: true }));
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Dispatch trip', exact: true }));
      await expect(page.getByText('Trip dispatched.').first()).toBeVisible();
      await pause(2500);
      await say(page, 'Here is the SMS gateway log: each shop got a text that its delivery is on the way');
      const orderNos = [o.full.orderNo, o.partial.orderNo, o.failed.orderNo, o.offline.orderNo];
      await expect.poll(() => smsMessages().filter((m) => orderNos.some((n) => m.text.includes(n))).length, { timeout: 30000 }).toBeGreaterThan(3).catch(() => {});
      await page.goto(U.STAFF + '/__smslog?match=' + encodeURIComponent(orderNos.join(',')));
      await pause(5500);
      await setDispatchSms(false);
      await page.goBack();
      await expect(page.getByText(tripNo).first()).toBeVisible();
      await say(page, 'The SMS setting is a switch the owner controls; it is switched off again after this demo');
      await pause(2000);
    }, { critical: true });
    state.ch8.dispatched = true;
    save();

    await step('driver', async () => {
      await park(E);
      await say(page, 'Now the driver. The delivery app is a web app that is installed on the phone');
      app = await E.openPhone(U.STAFF, '/delivery', 'Delivery app - driver (phone)');
      state.ch8.driverApp = true;
      const driverFile = E.sessionFile('driver');
      if (process.env.REUSE_DRIVER === '1' && fs.existsSync(driverFile)) {
        // debugging only: reuse the driver's saved session instead of a new SMS code
        await context.addCookies(JSON.parse(fs.readFileSync(driverFile, 'utf8')).cookies);
        E.cur = 'driver';
        await page.reload();
        await app.getByRole('heading', { name: 'My trip' }).or(app.getByRole('tab', { name: 'Phone' })).first().waitFor();
      }
      await app.getByRole('heading', { name: 'My trip' }).or(app.getByRole('tab', { name: 'Phone' })).first().waitFor();
      if (await app.getByRole('tab', { name: 'Phone' }).isVisible()) {
        await tap(page, app.getByRole('tab', { name: 'Phone' }));
        await typeInto(page, app.getByLabel('Phone number'), USERS.driver.phone);
        const prev = smsMessages().filter((m) => m.to === USERS.driver.phone).map((m) => /code is (\d{6})/.exec(m.text)?.[1]).filter(Boolean);
        await tap(page, app.getByRole('button', { name: 'Send code' }));
        await app.getByLabel('6-digit code').waitFor();
        await say(page, 'The driver signs in with a phone number and a code sent by SMS: no password to remember');
        await typeInto(page, app.getByLabel('6-digit code'), smsCode(USERS.driver.phone, prev));
        await tap(page, app.getByRole('button', { name: 'Verify and sign in' }));
      }
      E.cur = 'driver';
      await expect(app.getByRole('heading', { name: 'My trip' })).toBeVisible();
      await expect(app.getByText('0 of 4 stops done')).toBeVisible();
      await say(page, 'The trip is on the phone with its four stops. Once loaded, it keeps working with no network');
      await pause(3500);
    }, { critical: true });

    const stopLink = (no) => app.getByRole('link', { name: new RegExp(no) }).first();
    const backToTrip = async () => { await tap(page, app.getByRole('link', { name: 'My trip' }).first()); await expect(app.getByRole('heading', { name: 'My trip' })).toBeVisible(); };

    await step('stop1-full', async () => {
      await tap(page, stopLink(o.full.orderNo));
      await expect(app.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
      await say(page, 'First stop, Shop 6. For every product the driver can confirm what was delivered, what was short, what was refused. Here, everything is handed over');
      await pause(3000);
      await typeInto(page, app.getByLabel('Received by (optional)'), 'Mr. Karim');
      await tap(page, app.getByRole('button', { name: 'Confirm delivery' }));
      await expect(app.getByText(/INV-\d+/).first()).toBeVisible();
      await say(page, 'Delivery confirmed. The invoice is created automatically, right at the door');
      await pause(2500);
    }, { critical: true });

    await step('stop1-return', async () => {
      await say(page, 'The shop hands back 5 pieces it cannot sell. The driver records the return on the spot');
      await tap(page, app.getByRole('button', { name: 'Retailer returns goods' }));
      const dlg = app.getByRole('dialog');
      await dlg.getByRole('combobox', { name: 'Product' }).selectOption({ index: 1 }).catch(() => {});
      await typeSafe(page, dlg.getByLabel('Quantity returned'), '5');
      await choose(E, dlg.getByLabel('Condition'), 'Good');
      await typeSafe(page, dlg.getByLabel('Reason (optional)'), 'Wrong pack size ordered');
      await tap(page, dlg.getByRole('button', { name: 'Record return' }));
      await expect(app.getByText(/Return: /).first()).toBeVisible();
      await pause(2500);
    });

    await step('stop1-cash', async () => {
      await say(page, 'The driver also collects BDT 1,000 in cash. The office will have to verify it later');
      await tap(page, app.getByRole('button', { name: 'Collect payment' }));
      const dlg = app.getByRole('dialog');
      await typeSafe(page, dlg.getByLabel('Amount'), '1000');
      await tap(page, dlg.getByRole('button', { name: 'Record payment' }));
      await expect(app.getByText(/Collected /).first()).toBeVisible();
      await pause(2500);
      await backToTrip();
      await expect(app.getByText('1 of 4 stops done')).toBeVisible();
    }, { critical: true });

    await step('stop2-partial', async () => {
      await tap(page, stopLink(o.partial.orderNo));
      await expect(app.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
      await say(page, 'Next stop, Shop 8. Six pieces of the first product were damaged on the way: the driver enters 6 as short');
      await typeInto(page, app.getByLabel(/^Short \(missing from the vehicle\), /).first(), '6');
      await typeInto(page, app.getByLabel(/^Reason \(optional\), /).first(), 'Damaged on the way');
      await expect(app.getByText(/Adds up: /).first()).toBeVisible();
      await pause(2500);
      await say(page, 'The app checks that delivered, short and refused add up to what was loaded. Nothing can be lost in between');
      await tap(page, app.getByRole('button', { name: 'Confirm delivery' }));
      await expect(app.getByText(/INV-\d+/).first()).toBeVisible();
      await expect(app.getByText('Partly delivered').first()).toBeVisible();
      await say(page, 'The stop shows as partly delivered, and the invoice covers only what the shop really received');
      await pause(3000);
      await backToTrip();
    }, { critical: true });

    await step('stop3-failed', async () => {
      await tap(page, stopLink(o.failed.orderNo));
      await expect(app.getByRole('button', { name: 'Could not deliver' })).toBeVisible();
      await say(page, 'Next, Shop 10: the shop is closed. The driver cannot deliver and records why');
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'Could not deliver' }));
      const dlg = app.getByRole('dialog');
      await choose(E, dlg.getByLabel('Reason'), 'Shop closed');
      await tap(page, dlg.getByRole('button', { name: 'Mark as failed' }));
      await expect(app.getByText('Could not deliver').first()).toBeVisible();
      await say(page, 'The goods stay on the van and come back to the warehouse. No invoice is created for a failed stop');
      await pause(3500);
      await backToTrip();
      await expect(app.getByText('3 of 4 stops done')).toBeVisible();
    }, { critical: true });

    await step('stop4-offline', async () => {
      await tap(page, stopLink(o.offline.orderNo));
      await expect(app.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
      await say(page, 'Last stop: the van is in a basement car park with no signal. The phone goes offline');
      await context.setOffline(true);
      await expect(app.getByText('Offline', { exact: true })).toBeVisible();
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'Confirm delivery' }));
      await expect(app.getByText('Waiting to sync').first()).toBeVisible();
      await say(page, 'The delivery is saved on the phone and marked "Waiting to sync". Nothing is lost');
      await pause(3500);
      await say(page, 'Signal is back: the phone sends the saved delivery by itself, safely, and it can never be counted twice');
      await context.setOffline(false);
      await expect(app.getByText('Online', { exact: true })).toBeVisible();
      await expect(app.getByText('Waiting to sync')).toHaveCount(0, { timeout: 40000 });
      await expect(app.getByText(/INV-\d+/).first()).toBeVisible({ timeout: 40000 });
      await say(page, 'Synced. The offline delivery now has its invoice as well');
      await pause(3000);
      await backToTrip();
      await expect(app.getByText('4 of 4 stops done')).toBeVisible();
    }, { critical: true });

    await step('back-at-warehouse', async () => {
      await say(page, 'All four stops are done. Back at the depot the driver reports the trip as returned');
      await tap(page, app.getByRole('button', { name: 'Back at warehouse' }).first());
      await tap(page, app.getByRole('button', { name: 'Back at warehouse' }).last());
      await expect(app.getByText(/marked as returned/)).toBeVisible();
      await pause(3500);
    }, { critical: true });

    await step('checkin', async () => {
      await becomeStaff(E, 'warehouse');
      await say(page, 'Back in the office. The trip now shows "Back at warehouse" and waits for the goods to be checked in');
      await E.open('Trips', '/trips');
      await tap(page, page.getByRole('link', { name: tripNo }).first());
      await expect(page.getByText('Back at warehouse').first()).toBeVisible();
      await pause(3000);
      await say(page, 'Each stop shows its outcome: delivered, partly delivered or failed, with the invoice where there is one');
      const show = page.getByRole('button', { name: /Show outcome/ }).first();
      if (await show.isVisible().catch(() => false)) await tap(page, show);
      await page.mouse.wheel(0, 500);
      await pause(4000);
      await page.evaluate(() => window.scrollTo(0, 0));
      await tap(page, page.getByRole('link', { name: 'Check in' }).or(page.getByRole('button', { name: 'Check in' })).first());
      await expect(page.getByRole('heading', { name: 'Goods expected back' })).toBeVisible();
      await say(page, 'Check-in: the warehouse counts what physically came back and compares it with what should have come back');
      await pause(3500);
      const countInputs = page.getByLabel(/^Counted quantity of /);
      const n = await countInputs.count();
      for (let i = 0; i < n; i++) {
        const match = page.getByRole('button', { name: /^Matches expected: / }).nth(i);
        if (i === 0) {
          // one product is counted 2 short on purpose: this becomes a stock discrepancy to resolve later
          const expected = Number((await countInputs.nth(i).locator('xpath=ancestor::tr').locator('td').nth(1).innerText()).match(/\d[\d,]*/)?.[0].replace(/,/g, ''));
          await typeInto(page, countInputs.nth(i), String(Math.max(0, expected - 2)));
        } else {
          await tap(page, match);
        }
      }
      await say(page, 'One product is two pieces short of the expected count: the difference is recorded, not hidden');
      await pause(2500);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await say(page, 'The return the shop handed over at the door is decided here: approve it, and a credit note is issued');
      const approve = page.getByRole('button', { name: 'Approve', exact: true }).first();
      await approve.scrollIntoViewIfNeeded();
      await tap(page, approve);
      await pause(2500);
      await tap(page, page.getByRole('button', { name: 'Review and check in' }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Check in trip' }));
      await expect(page.getByText(/is checked in|Trip .* checked in|checked in/i).first()).toBeVisible();
      await say(page, 'Checked in. The returned goods are back in stock, the trip is closed, and the difference went to the discrepancy list');
      await pause(4000);
    }, { critical: true });

    await step('reschedule', async () => {
      await say(page, 'The failed order is not forgotten: it can be rescheduled for another trip');
      await page.goto(U.STAFF + '/orders');
      await tap(page, page.getByRole('link', { name: o.failed.orderNo }));
      await expect(page.getByRole('heading', { name: o.failed.orderNo })).toBeVisible();
      await expect(page.getByText('Delivery failed').first()).toBeVisible();
      await pause(2000);
      await tap(page, page.getByRole('button', { name: 'Reschedule', exact: true }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Reschedule', exact: true }));
      await expect(page.getByText('Order rescheduled. It is packed again.').first()).toBeVisible();
      await say(page, 'The order is packed again and its stock is reserved: it can join the next trip');
      await pause(3500);
    });
  },
});

// ----------------------------------------------------------------------------- portal helpers (retailer on a phone)
const PORTAL_USER = { phone: '+8801811000213', name: 'Rina Retailer', code: 'RT008', label: 'Retailer portal - Shop 8 (phone)' };

function portalCookies(all) { return all.filter((c) => c.domain.includes('shop.localhost')); }

/** Open a portal page in the phone frame; sign in with the SMS code if there is no saved retailer session. */
async function portalOpen(E, route) {
  const { page, say, tap, typeInto, expect } = E;
  const saved = savedCookies(E, 'portal');
  if (saved.length) await E.context.addCookies(saved);
  let app = await E.openPhone(URLS.PORTAL, route, PORTAL_USER.label);
  const phoneInput = app.getByLabel('Phone number');
  const anyAuthed = app.getByRole('navigation').first();
  await phoneInput.or(anyAuthed).first().waitFor({ timeout: 30000 });
  if (await phoneInput.isVisible()) {
    await say(page, 'The shop owner signs in on the phone with a code sent by SMS. No password to remember');
    await typeInto(page, phoneInput, PORTAL_USER.phone);
    const prev = smsMessages().filter((m) => m.to === PORTAL_USER.phone).map((m) => /code is (\d{6})/.exec(m.text)?.[1]).filter(Boolean);
    await tap(page, app.getByRole('button', { name: 'Send code' }));
    await app.getByLabel('6-digit code').waitFor();
    await typeInto(page, app.getByLabel('6-digit code'), smsCode(PORTAL_USER.phone, prev));
    await tap(page, app.getByRole('button', { name: 'Verify and sign in' }));
    await anyAuthed.waitFor({ timeout: 30000 });
    E.jar.portal = portalCookies((await E.context.storageState()).cookies);
    await E.pause(1500);
    app = await E.openPhone(URLS.PORTAL, route, PORTAL_USER.label); // go to the page we came for
    await anyAuthed.waitFor({ timeout: 30000 });
  }
  E.jar.portal = portalCookies((await E.context.storageState()).cookies);
  return app;
}

// ============================================================================= CHAPTER 9
chapters.push({
  n: 9, slug: 'returns', title: 'Returns',
  subtitle: 'Goods come back with a request, a second pair of eyes, a stock check-in and a credit note.',
  startSession: 'warehouse',
  async setup(state) {
    await ensureUsers();
    await ensurePortalUser(PORTAL_USER.code, PORTAL_USER.phone, PORTAL_USER.name);
    if (!state.ch8?.full) throw new Error('chapter 8 data missing: record chapter 8 first');
    // A return the warehouse manager raised in the office (the scene then shows that she cannot approve her own request).
    const order = (await must('owner', 'GET', '/orders/' + state.ch8.full.id)).body;
    const line = order.lines.find((l) => l.sku === 'SKU-001');
    const r = await must('warehouse', 'POST', '/returns', {
      orderId: order.id, reason: 'Cartons crushed in the shop',
      lines: [{ orderLineId: line.id, quantityBase: 2 + Math.floor(Math.random() * 3), condition: 'DAMAGED' }],
    });
    state.ch9 = { officeReturnNo: r.body.returnNo, officeReturnId: r.body.id };
  },
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, save, typeInto, URLS: U } = E;
    const o = state.ch8;
    let portalReturnNo;
    await step('list', async () => {
      await becomeStaff(E, 'warehouse');
      await E.open('Returns', '/returns');
      await expect(page.getByRole('heading', { name: 'Returns', exact: true })).toBeVisible();
      await say(page, 'Returns: everything the shops send back is in one list, whether it came from the driver, the phone portal or the counter');
      const door = page.getByRole('row').filter({ hasText: 'Driver visit' }).first();
      await expect(door).toBeVisible();
      await pause(3000);
      await point(page, door);
      await say(page, 'This one was taken by the driver at the shop door. It was approved at trip check-in and already carries a credit note');
      await pause(3500);
    }, { critical: true });

    await step('portal-request', async () => {
      await say(page, 'A shop can also ask for a return itself. Shop 8 received a short delivery, and two items arrived damaged');
      const app = await portalOpen(E, '/returns/new');
      await expect(app.getByRole('heading', { name: 'Request a return' }).first()).toBeVisible();
      await choose(E, app.getByLabel('Which delivery is it from?'), (await app.getByLabel('Which delivery is it from?').locator('option').allTextContents()).find((t) => t.includes(o.partial.orderNo)));
      await say(page, 'The shop picks the delivered order, then the items and how many come back');
      const card = app.locator('li').filter({ has: app.getByRole('heading', { name: 'Product 4' }) }).first();
      await card.scrollIntoViewIfNeeded();
      await typeInto(page, card.getByLabel(/^Quantity/), '2');
      await page.keyboard.press('Enter');
      await choose(E, card.getByLabel('Condition'), 'Damaged');
      await choose(E, app.getByLabel('Why are you returning it?'), 'Damaged');
      await say(page, 'Condition and reason are required, so the warehouse knows what to expect. Returns are only accepted for a few days after delivery');
      await tap(page, app.getByRole('button', { name: 'Send return request' }));
      await expect(app.getByText(/Return requested/).first()).toBeVisible();
      await pause(3500);
    }, { critical: true });

    await step('approve', async () => {
      await say(page, 'Back in the office the request is waiting. The warehouse manager opens it and checks the details');
      await page.goto(U.STAFF + '/returns');
      const requested = page.getByRole('row').filter({ hasText: 'Shop 8' }).filter({ hasText: 'Requested' }).first();
      await expect(requested).toBeVisible();
      await point(page, requested);
      portalReturnNo = (await requested.getByRole('link').first().innerText()).trim();
      state.ch9.portalReturnNo = portalReturnNo; save();
      await tap(page, requested.getByRole('link').first());
      await expect(page.getByRole('heading', { name: portalReturnNo })).toBeVisible();
      state.ch9.portalReturnId = page.url().split('/').pop().split('?')[0]; save();
      await pause(3000);
      await say(page, 'The shop asked for this return, so the manager is a second person and can approve it. The stock does not change yet');
      await tap(page, page.getByRole('button', { name: 'Approve', exact: true }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }));
      await expect(page.getByText('Return approved.').first()).toBeVisible();
      await pause(3000);
    }, { critical: true });

    await step('self-approval', async () => {
      await say(page, 'A rule protects the money: nobody approves a return they raised themselves. This one was raised by the warehouse manager');
      await page.goto(U.STAFF + '/returns/' + state.ch9.officeReturnId);
      await expect(page.getByRole('heading', { name: state.ch9.officeReturnNo })).toBeVisible();
      await pause(2500);
      await tap(page, page.getByRole('button', { name: 'Approve', exact: true }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }));
      await expect(page.getByRole('dialog').getByRole('alert').or(page.getByRole('dialog').getByText(/yourself|own|another|someone else/i)).first()).toBeVisible();
      await say(page, 'The system refuses: someone else must approve. The owner steps in');
      await pause(4000);
      await tap(page, page.getByRole('dialog').getByRole('button', { name: /Close|Cancel/ }).first());
      await becomeStaff(E, 'owner');
      await page.goto(U.STAFF + '/returns/' + state.ch9.officeReturnId);
      await expect(page.getByRole('heading', { name: state.ch9.officeReturnNo })).toBeVisible();
      await tap(page, page.getByRole('button', { name: 'Approve', exact: true }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }));
      await expect(page.getByText('Return approved.').first()).toBeVisible();
      await say(page, 'Approved by the owner. Two people, two decisions, both on record');
      await pause(3000);
    }, { critical: true });

    await step('receive', async () => {
      await becomeStaff(E, 'warehouse');
      await say(page, 'The goods arrive at the warehouse. The manager receives the approved return');
      await page.goto(U.STAFF + '/returns/' + state.ch9.portalReturnId);
      await expect(page.getByRole('heading', { name: state.ch9.portalReturnNo })).toBeVisible();
      await pause(2000);
      await tap(page, page.getByRole('button', { name: 'Receive', exact: true }));
      const dlg = page.getByRole('dialog');
      await expect(dlg.getByText(/credit note of/i)).toBeVisible();
      await say(page, 'Receiving does three things: the good items go back into stock, damaged items are written off, and a credit note is issued');
      await pause(4500);
      await tap(page, dlg.getByRole('button', { name: 'Receive', exact: true }));
      await expect(page.getByText('Return received and credit note posted.').first()).toBeVisible();
      await say(page, 'Done. The return is received and shows its credit note number and value');
      await pause(3500);
      await page.mouse.wheel(0, 400);
      await pause(2500);
    }, { critical: true });

    await step('stock', async () => {
      await say(page, 'The stock ledger records the movement: what came back into stock and what was written off as damaged');
      await page.goto(U.STAFF + '/stock/movements');
      await expect(page.getByRole('heading', { name: /Stock ledger/ }).first()).toBeVisible();
      await pause(5000);
    });

    await step('retailer-view', async () => {
      await say(page, 'And the shop sees the credit note on its own statement, on its phone');
      const app = await portalOpen(E, '/account/statement');
      await expect(app.getByRole('heading', { name: 'Statement' })).toBeVisible();
      await expect(app.getByText('Credit note').first()).toBeVisible();
      await pause(5500);
    });
  },
});

// ============================================================================= CHAPTER 10
chapters.push({
  n: 10, slug: 'money', title: 'Money',
  subtitle: 'Receivables, cash checks, payments, adjustments and statements, always with a second person.',
  startSession: 'accountant',
  async setup(state) {
    await ensureUsers();
    await ensurePortalUser(PORTAL_USER.code, PORTAL_USER.phone, PORTAL_USER.name);
    if (!state.ch8?.full) throw new Error('chapter 8 data missing: record chapter 8 first');
    const retailers = await listAll('owner', '/retailers');
    const rt10 = retailers.find((r) => r.code === 'RT010');
    // The owner took a cheque from a shop owner during a visit: waiting for someone ELSE to verify it.
    const chq = 'CHQ-' + (40000 + Math.floor(Math.random() * 9000));
    const c = await must('owner', 'POST', '/payments/collections', {
      retailerId: rt10.id, amount: money(55000 + Math.floor(Math.random() * 90) * 100), method: 'CHEQUE', reference: chq, collectedAt: new Date().toISOString(),
    });
    state.ch10 = { chequeNo: c.body.paymentNo, chequeRef: chq, rand: 700 + Math.floor(Math.random() * 90) };
  },
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, save, typeInto, URLS: U } = E;
    const c = state.ch10;
    const row = (text) => page.getByRole('row').filter({ hasText: text }).first();

    await step('balances', async () => {
      await becomeStaff(E, 'accountant');
      await E.open('Receivables', '/receivables/balances');
      await expect(page.getByRole('heading', { name: 'Receivables' }).first()).toBeVisible();
      await expect(page.getByRole('link', { name: /Shop 6/ }).first()).toBeVisible();
      await say(page, 'The accountant starts with receivables: what every shop owes, set against its credit limit');
      await pause(3000);
      await point(page, row('Shop 8'));
      await say(page, 'Shop 8 owes the invoice for what it really received. The credit note for its return is already taken off');
      await pause(3500);
    }, { critical: true });

    await step('verify-cash', async () => {
      await E.open('Payments', '/payments');
      await expect(page.getByRole('heading', { name: 'Payments', exact: true })).toBeVisible();
      await expect(page.getByRole('listitem').filter({ hasText: /1,000\.00 · Cash/ }).first()).toBeVisible();
      await say(page, 'The BDT 1,000 the driver collected in cash at Shop 6 is waiting here. Money taken in the field is never trusted until someone else checks it');
      await pause(3500);
      const mine = page.getByRole('listitem').filter({ hasText: /1,000\.00 · Cash/ }).getByRole('button', { name: /^Verify/ }).first();
      await tap(page, mine);
      await expect(page.getByRole('dialog')).toBeVisible();
      await say(page, 'The accountant confirms the cash was handed in. If the amount differs, a corrected amount can be entered');
      await pause(2500);
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true }));
      await expect(page.getByText(/verified\./).first()).toBeVisible();
      await say(page, 'Verified: the payment is posted to the shop\'s account and its balance goes down');
      await pause(3000);
    }, { critical: true });

    await step('bank-payment', async () => {
      await tap(page, page.getByRole('button', { name: 'Record payment' }).first());
      const dlg = page.getByRole('dialog');
      await pickRetailer(E, dlg, 'Shop 6');
      await choose(E, dlg.getByLabel('Method'), 'Bank transfer');
      await typeInto(page, dlg.getByLabel('Amount'), '500');
      await typeInto(page, dlg.getByLabel('Reference'), 'BANK-TRF-' + c.rand);
      await say(page, 'When a shop pays by bank transfer, the accountant records it directly, with the bank reference');
      await pause(2500);
      await tap(page, dlg.getByRole('button', { name: 'Record payment' }));
      await expect(page.getByText(/recorded\./).first()).toBeVisible();
      await pause(3500);
    });

    await step('portal-paid', async () => {
      await say(page, 'Shops can also report their own payments. Shop 8 paid by bank and tells the distributor on its phone');
      const app = await portalOpen(E, '/payments/new');
      await expect(app.getByRole('heading', { name: 'I paid' }).first()).toBeVisible();
      await typeInto(page, app.getByLabel('Amount paid'), '800');
      await choose(E, app.getByLabel('How did you pay?'), 'Bank transfer');
      await typeInto(page, app.getByLabel('Transaction reference'), 'SHOP8-' + c.rand);
      await say(page, 'Amount, how it was paid and the bank reference. The balance only changes after the distributor checks it');
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'Send to distributor' }));
      await expect(app.getByText(/Payment sent/).first()).toBeVisible();
      await pause(2500);
      await say(page, 'A second report: this time the shop mistyped the bank reference');
      const app2 = await E.openPhone(URLS.PORTAL, '/payments/new', PORTAL_USER.label);
      await expect(app2.getByRole('heading', { name: 'I paid' }).first()).toBeVisible();
      await typeInto(page, app2.getByLabel('Amount paid'), '300');
      await choose(E, app2.getByLabel('How did you pay?'), 'Bank transfer');
      await typeInto(page, app2.getByLabel('Transaction reference'), 'SHOP8-WRONG-' + c.rand);
      await tap(page, app2.getByRole('button', { name: 'Send to distributor' }));
      await expect(app2.getByText(/Payment sent/).first()).toBeVisible();
      await pause(3000);
    });

    await step('verify-portal', async () => {
      await say(page, 'In the office the reference shows up as a payment to verify. The accountant checks it against the bank statement');
      await page.goto(U.STAFF + '/payments');
      const prow = page.getByRole('row').filter({ hasText: 'SHOP8-' + c.rand }).first();
      await expect(prow).toBeVisible();
      await point(page, prow);
      await pause(1500);
      await tap(page, prow.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: 'Verify' }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true }));
      await expect(page.getByText(/verified\./).first()).toBeVisible();
      await say(page, 'Confirmed. The balance of Shop 8 goes down by BDT 800');
      await pause(3000);
      const wrow = page.getByRole('row').filter({ hasText: 'SHOP8-WRONG-' + c.rand }).first();
      await expect(wrow).toBeVisible();
      await say(page, 'The second reference does not appear in the bank statement, so it is rejected, and the shop is told why');
      await point(page, wrow);
      await tap(page, wrow.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: 'Reject' }));
      await typeInto(page, page.getByRole('dialog').getByLabel('Reason'), 'Reference not found in the bank statement');
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Reject', exact: true }));
      await expect(page.getByText(/rejected\./).first()).toBeVisible();
      await pause(3000);
    });

    await step('request-adjustment', async () => {
      await E.open('Adjustments', '/receivables/adjustments').catch(() => {});
      await page.goto(U.STAFF + '/receivables/adjustments');
      await expect(page.getByRole('heading', { name: 'Balance adjustments' })).toBeVisible();
      await say(page, 'Sometimes a balance needs a correction. The accountant asks for an adjustment, for example a goodwill credit for Shop 8');
      await tap(page, page.getByRole('button', { name: 'Request adjustment' }).first());
      const dlg = page.getByRole('dialog');
      await pickRetailer(E, dlg, 'Shop 8');
      await point(page, dlg.getByLabel('Effect on the balance'));
      await dlg.getByLabel('Effect on the balance').selectOption({ label: 'Decrease (-): the retailer owes less' });
      await typeInto(page, dlg.getByLabel('Amount'), '150');
      await typeInto(page, dlg.getByLabel('Reason'), 'Goodwill credit for damaged goods');
      await pause(2500);
      await tap(page, dlg.getByRole('button', { name: 'Send request' }));
      await expect(page.getByText(/Adjustment requested/).first()).toBeVisible();
      await say(page, 'The request waits. It cannot change any balance until someone else approves it');
      await pause(3500);
    });

    await step('owner-checks', async () => {
      await becomeStaff(E, 'owner');
      await page.goto(U.STAFF + '/payments');
      await expect(page.getByRole('heading', { name: 'Payments', exact: true })).toBeVisible();
      const chq = page.getByRole('listitem').filter({ hasText: c.chequeNo }).first();
      await expect(chq).toBeVisible();
      await say(page, 'Now the owner. A cheque was collected by the owner personally on a visit and is waiting for verification');
      await pause(3500);
      await tap(page, chq.getByRole('button', { name: /^Verify/ }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Verify', exact: true }));
      await expect(page.getByRole('dialog').getByText(/collected or submitted this payment yourself/)).toBeVisible();
      await say(page, 'The owner cannot verify money they collected themselves. Whoever takes money never confirms it');
      await pause(4500);
      await tap(page, page.getByRole('dialog').getByRole('button', { name: /Cancel|Close/ }).first());

      await page.goto(U.STAFF + '/receivables/adjustments');
      await expect(page.getByRole('heading', { name: 'Balance adjustments' })).toBeVisible();
      await say(page, 'But the owner can approve the accountant\'s adjustment request, because someone else asked for it');
      await pause(2500);
      const arow = page.getByRole('row').filter({ hasText: 'Shop 8' }).filter({ hasText: 'Waiting for approval' }).first();
      await expect(arow).toBeVisible();
      await point(page, arow);
      await tap(page, arow.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: 'Approve' }));
      await tap(page, page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }));
      await expect(page.getByText('Adjustment approved and posted.').first()).toBeVisible();
      await say(page, 'Approved and posted to the shop\'s account');
      await pause(3000);
    }, { critical: true });

    await step('reject-cheque', async () => {
      await becomeStaff(E, 'accountant');
      await page.goto(U.STAFF + '/payments');
      const chq = page.getByRole('listitem').filter({ hasText: c.chequeNo }).first();
      await expect(chq).toBeVisible();
      await say(page, 'The accountant checks the cheque with the bank. It is not covered, so it is rejected with a reason');
      await tap(page, chq.getByRole('button', { name: /^Reject/ }));
      const dlg = page.getByRole('dialog');
      await typeInto(page, dlg.getByLabel('Reason'), 'Bank says the cheque is not covered');
      await tap(page, dlg.getByRole('button', { name: 'Reject', exact: true }));
      await expect(page.getByText(/rejected\./).first()).toBeVisible();
      await pause(3500);
    });

    await step('statement', async () => {
      await page.goto(U.STAFF + '/receivables/balances');
      await tap(page, row('Shop 8').getByRole('link', { name: /Statement/ }));
      await expect(page.getByRole('heading', { name: /Statement/ }).first()).toBeVisible();
      await expect(page.getByText('Closing balance').first()).toBeVisible();
      await say(page, 'The statement of Shop 8: the opening balance, every invoice, credit note, payment and adjustment, a running balance and the closing balance');
      await pause(5000);
      await page.mouse.wheel(0, 380);
      await pause(4500);
    });

    await step('retailer-account', async () => {
      await say(page, 'The shop sees the same truth on its own phone: what it owes and how much credit it has left');
      const app = await portalOpen(E, '/account');
      await expect(app.getByRole('heading', { name: 'Account' }).first()).toBeVisible();
      await pause(4500);
      await tap(page, app.getByRole('link', { name: 'See the statement' }));
      await expect(app.getByRole('heading', { name: 'Statement' })).toBeVisible();
      await say(page, 'Its own statement matches the distributor\'s ledger, line by line');
      await pause(5000);
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await app.getByRole('navigation').first().waitFor();
      await openPaymentsList(E, app);
    });
  },
});

async function openPaymentsList(E, app) {
  const { page, say, pause, expect } = E;
  await E.openPhone(URLS.PORTAL, '/payments', PORTAL_USER.label);
  const a = page.frameLocator('#app');
  await expect(a.getByRole('heading', { name: 'My payments' }).first()).toBeVisible();
  await say(page, 'And the shop can follow each payment it reported: confirmed, or not accepted with the reason');
  await pause(4500);
}

// ============================================================================= CHAPTER 11
chapters.push({
  n: 11, slug: 'control-reports', title: 'Control and reports',
  subtitle: 'Who did what, differences that need a decision, exports for the books and the numbers at a glance.',
  startSession: 'owner',
  async setup(state) {
    await ensureUsers();
  },
  async run(E) {
    const { page, context, say, tap, point, pause, expect, step, state, typeInto, URLS: U } = E;
    await step('audit', async () => {
      await becomeStaff(E, 'owner');
      await E.open('Audit log', '/audit-log');
      await expect(page.getByRole('heading', { name: 'Audit log' }).first()).toBeVisible();
      await say(page, 'The audit log keeps a record of who did what and when: every approval, payment, return and stock change');
      await expect(page.getByText('Show changes').first()).toBeVisible();
      await pause(3000);
      await say(page, 'It can be narrowed down. Here: everything the accountant did');
      await choose(E, page.getByLabel('Person'), 'Anika Accountant');
      await expect(page.getByRole('row').filter({ hasText: 'Anika Accountant' }).first()).toBeVisible();
      await pause(3500);
      await say(page, 'And by type of record: only payments');
      await typeInto(page, page.getByLabel('Record type'), 'payment');
      await pause(3000);
      const first = page.getByRole('button', { name: /^Show changes/ }).first();
      await tap(page, first);
      await say(page, 'Each entry can be opened to see exactly which fields changed, before and after');
      await pause(5000);
    }, { critical: true });

    await step('discrepancy', async () => {
      await E.open('Discrepancies', '/discrepancies');
      await expect(page.getByRole('heading', { name: 'Discrepancies' }).first()).toBeVisible();
      await say(page, 'Differences are never hidden. This one comes from the check-in of the delivery trip: two pieces were missing from the count');
      const row = page.getByRole('row').filter({ hasText: 'Check-in variance' }).filter({ hasText: 'Open' }).first();
      await expect(row).toBeVisible();
      await point(page, row);
      await pause(2500);
      await tap(page, row.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: /Resolve/ }));
      const dlg = page.getByRole('dialog');
      await expect(dlg).toBeVisible();
      await say(page, 'The owner decides what happened and records it: here the pieces are written off');
      await choose(E, dlg.getByLabel('Resolution'), 'Written off');
      await typeInto(page, dlg.getByLabel('Note'), 'Counted twice at check-in; two pieces damaged in the van');
      await pause(1500);
      await tap(page, dlg.getByRole('button', { name: /^Resolve/ }).last());
      await expect(page.getByText('Discrepancy resolved.').first()).toBeVisible();
      await say(page, 'Resolved, with who decided and why, kept for later review');
      await pause(3500);
    });

    await step('export', async () => {
      await E.open('Orders', '/orders');
      await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await say(page, 'Reports for the books: any list can be exported to a CSV file that opens in Excel. Here, the orders');
      await pause(2500);
      await tap(page, page.getByRole('button', { name: 'Export CSV' }));
      await expect(page.getByText(/Preparing your export|Export ready/).first()).toBeVisible();
      await say(page, 'The export is prepared in the background, so a big list never freezes the screen');
      const ready = page.getByText(/Export ready/).first();
      await expect(ready).toBeVisible({ timeout: 60000 });
      await say(page, 'It is ready, with the number of rows. Download it');
      const [download] = await Promise.all([
        page.waitForEvent('download', { timeout: 30000 }),
        tap(page, page.getByRole('button', { name: /Download/ }).or(page.getByRole('link', { name: /Download/ })).first()),
      ]);
      state.ch11 = { exportFile: download.suggestedFilename() };
      await pause(3500);
      await E.open('My exports', '/exports');
      await expect(page.getByRole('heading', { name: 'My exports' })).toBeVisible();
      await say(page, 'My exports lists every file requested, kept for 7 days');
      await pause(4500);
    });

    await step('dashboard', async () => {
      await E.open('Home', '/');
      await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
      await say(page, 'Back on the dashboard, the numbers reflect everything that happened: orders, deliveries, payments to verify');
      const refresh = page.getByRole('button', { name: 'Refresh' });
      if (await refresh.isVisible().catch(() => false)) await tap(page, refresh);
      await pause(3500);
      await point(page, page.getByText('Receivables outstanding'));
      await say(page, 'Receivables outstanding, retailers over their credit limit and money waiting for verification are one glance away');
      await pause(3500);
      await page.mouse.wheel(0, 420);
      await say(page, 'The chart shows orders by status, and the pending-work list shows what still needs a person');
      await pause(5000);
    });
  },
});

// ============================================================================= CHAPTER 12
chapters.push({
  n: 12, slug: 'closing', title: 'Closing', subtitle: '',
  async run(E) {
    const { page, card, hideCard } = E;
    await card(page, 'What you saw',
      'From a shop\'s phone order to the money in the bank: picking, dispatch, an offline delivery app, returns, payments checked by a second person, statements, audit trail and reports - one connected flow.', 5000);
    await hideCard(page);
    await card(page, 'Honest status',
      'Demo on local test data. Not yet deployed; load and security testing still to do.', 6000);
  },
});

chapters.sort((a, b) => a.n - b.n);
