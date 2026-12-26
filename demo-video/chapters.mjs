// The chapters of the tour. Each chapter runs in its own browser context and becomes its own video file.
import { FAST } from './lib.mjs';

export const OWNER = { email: 'owner@demo.local', password: 'demo-owner-password' };
export const DRIVER_PHONE = '+8801711000001';
export const RETAILER_PHONE = '+8801711000002';

// ----------------------------------------------------------------------------- shared helpers
export async function staffLogin(E, who = OWNER) {
  const { page, URLS, typeInto, tap, expect } = E;
  await page.goto(URLS.STAFF + '/login');
  await typeInto(page, page.getByRole('textbox', { name: 'Email' }), who.email);
  await typeInto(page, page.getByLabel('Password', { exact: true }), who.password);
  await tap(page, page.getByRole('button', { name: 'Sign in', exact: true }));
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
}

export async function clearSession(E) {
  await E.context.clearCookies();
  await E.page.evaluate(() => { localStorage.clear(); sessionStorage.removeItem('__nothing'); }).catch(() => {});
}

export const shot2 = (E, n) => E.shot(n);
export const go = async (E, p) => {
  await E.page.goto(E.URLS.STAFF + p);
};

/** Click an option of a native select the way a viewer can follow: point, then choose. */
export async function choose(E, locator, label) {
  await E.point(E.page, locator);
  if (typeof label === 'number') await locator.selectOption({ index: label });
  else await locator.selectOption({ label });
}

// ----------------------------------------------------------------------------- chapters
export const chapters = [];

chapters.push({
  n: 0, slug: 'intro', title: 'Distributor Platform - product tour',
  subtitle: 'From the retailer\'s order to the money in the bank, on one platform.',
  async run(E) {
    const { page, card, hideCard, say, URLS } = E;
    const list = [
      '1  Overview and dashboard', '2  The retailer portal (phone)', '3  Orders in the office',
      '4  Warehouse picking', '5  Dispatch and delivery, with offline mode',
      '6  Money: payments, balances, statements', '7  Closing',
    ];
    await card(page, 'What you will see',
      list.map((l) => `<span style="display:inline-block;width:48%;text-align:left;font-size:30px;line-height:1.8">${l}</span>`).join('')
      + '<br><br><span style="font-size:24px;opacity:.8">All screens are real, on a local test environment with demo data. Captions explain each step.</span>', 11000);
    await hideCard(page);
  },
});

chapters.push({
  n: 1, slug: 'overview', title: 'Overview and dashboard',
  subtitle: 'The owner\'s home screen, languages, notifications and the setup checklist.',
  async run(E) {
    const { page, say, tap, point, pause, expect, nav, open, step } = E;
    await step('login', async () => {
      await say(page, 'The owner signs in to the staff web app with e-mail and password', 3000);
      await staffLogin(E);
    }, { critical: true });
    await step('dashboard', async () => {
      await say(page, 'The dashboard shows the day at a glance: orders, deliveries, orders on hold, open discrepancies');
      await pause(2500);
      await point(page, page.getByText('Receivables outstanding'));
      await say(page, 'Money figures too: what retailers owe, who is over their credit limit, payments waiting to be verified');
      await pause(2500);
      await point(page, page.getByRole('heading', { name: 'Orders by status' }));
      await say(page, 'Charts and a pending-work list show what needs attention first');
      await page.mouse.wheel(0, 380);
      await pause(3500);
      await page.mouse.wheel(0, -380);
    });
    await step('language', async () => {
      await say(page, 'The whole app works in English and in Bangla - one click switches every screen');
      const lang = page.locator('header select').first();
      await point(page, lang);
      await lang.selectOption({ label: 'বাংলা' });
      await pause(3500);
      await lang.selectOption({ index: 0 });
      await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
    });
    await step('bell', async () => {
      await say(page, 'The bell collects notifications, for example orders that need approval');
      await tap(page, page.getByRole('button', { name: /^Notifications/ }));
      await pause(3000);
      await page.keyboard.press('Escape');
    });
    await step('onboarding', async () => {
      await open('Setup checklist', '/onboarding');
      await expect(page.getByRole('heading', { name: 'Setup checklist' })).toBeVisible();
      await say(page, 'A setup checklist guides a new distributor: warehouse, products, prices, routes, retailers, team, opening stock - then go live');
      await pause(4500);
    });
  },
});


// ----------------------------------------------------------------------------- chapter 5
async function addToCart(E, app, productName, unitLabel, qty) {
  const { page, tap, typeInto, pause } = E;
  const cardEl = app.locator('li, article').filter({ has: app.getByRole('heading', { name: productName }) }).first();
  await cardEl.scrollIntoViewIfNeeded();
  const unitSelect = cardEl.locator('select').first();
  if (await unitSelect.count()) {
    const opts = await unitSelect.locator('option').allTextContents();
    const hit = opts.find((o) => o.toUpperCase().startsWith(unitLabel));
    await unitSelect.selectOption({ label: hit });
    await pause(500);
  }
  await tap(page, cardEl.getByRole('button', { name: /^Add to cart/ }));
  if (qty > 1 && qty <= 4) {
    for (let i = 1; i < qty; i++) await tap(page, cardEl.getByRole('button', { name: /^More:/ }));
  } else if (qty > 4) {
    await typeInto(page, cardEl.getByLabel(/^Quantity:/), String(qty));
  }
}

chapters.push({
  n: 5, slug: 'retailer-portal', title: 'The retailer portal',
  subtitle: 'A shop owner orders from the phone: no password, prices and stock live.',
  savePortalSession: true,
  async run(E) {
    const { page, say, tap, point, pause, expect, step, typeInto, state, save, URLS, readSmsCode } = E;
    let app;
    await step('login', async () => {
      await say(page, 'The retailer opens the portal on a phone. No password to remember: a 6-digit code arrives by SMS');
      app = await E.openPhone(URLS.PORTAL, '/', 'Retailer portal - Demo Shop (phone)');
      const phoneInput = app.getByLabel('Phone number');
      const hello = app.getByRole('heading', { name: /Hello/ });
      await phoneInput.or(hello).first().waitFor();
      if (await phoneInput.isVisible()) {
        await typeInto(page, phoneInput, RETAILER_PHONE);
        await tap(page, app.getByRole('button', { name: 'Send code' }));
        await app.getByLabel('6-digit code').waitFor();
        await typeInto(page, app.getByLabel('6-digit code'), readSmsCode(RETAILER_PHONE));
        await tap(page, app.getByRole('button', { name: 'Verify and sign in' }));
      }
      await expect(hello).toBeVisible();
      await say(page, 'Signed in. The shop sees its own balance and credit, and can reorder in two taps');
      await pause(3500);
    }, { critical: true });

    await step('language', async () => {
      await say(page, 'The portal also speaks Bangla - one tap to switch, and back');
      const lang = app.locator('select').first();
      await point(page, lang);
      await lang.selectOption({ label: 'বাংলা' });
      await pause(3500);
      await lang.selectOption({ label: 'English' });
      await expect(app.getByRole('heading', { name: /Hello/ })).toBeVisible();
    });

    await step('order-a', async () => {
      await tap(page, app.getByRole('link', { name: 'Browse the catalogue' }));
      await expect(app.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
      await say(page, 'The catalogue shows the shop\'s own prices, units (cases and pieces) and whether stock is available');
      await pause(3500);
      await say(page, 'Adding to the cart: 2 cases of Cola, 12 pieces of Biscuits and 1 case of Drinking water');
      await addToCart(E, app, 'Cola 250 ml', 'CASE', 2);
      await addToCart(E, app, 'Biscuits 100 g', 'PCS', 12);
      await addToCart(E, app, 'Drinking water 500 ml', 'CASE', 1);
      await tap(page, app.getByRole('link', { name: /^Cart/ }));
      await expect(app.getByRole('heading', { name: 'Your cart' })).toBeVisible();
      await say(page, 'The cart shows prices, discounts and tax before anything is ordered');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'Go to checkout' }));
      await expect(app.getByRole('heading', { name: 'Place your order' })).toBeVisible();
      await say(page, 'Checkout: one tap places the order. If the network hiccups, a retry never creates it twice');
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'Place order' }));
      await expect(app.getByRole('heading', { name: 'Order placed' })).toBeVisible();
      state.orderA = (await app.locator('main').innerText()).match(/SO-\d+/)?.[0];
      save();
      await say(page, `Order ${state.orderA} is placed and visible to the distributor immediately`);
      await pause(2500);
    }, { critical: true });

    await step('order-b', async () => {
      await say(page, 'A second, smaller order from the same shop - it will become a second delivery stop');
      await tap(page, app.getByRole('link', { name: 'Keep shopping' }));
      await expect(app.getByRole('heading', { name: 'Cola 250 ml' })).toBeVisible();
      // vary the quantity per take: an identical repeat order is (rightly) held as a possible duplicate
      state.oilQty = 5 + Math.floor(Math.random() * 20);
      save();
      await addToCart(E, app, 'Rice 1 kg', 'CASE', 1);
      await addToCart(E, app, 'Soybean oil 1 L', 'PCS', state.oilQty);
      await tap(page, app.getByRole('link', { name: /^Cart/ }));
      await expect(app.getByRole('heading', { name: 'Your cart' })).toBeVisible();
      await tap(page, app.getByRole('link', { name: 'Go to checkout' }));
      await tap(page, app.getByRole('button', { name: 'Place order' }));
      await expect(app.getByRole('heading', { name: 'Order placed' })).toBeVisible();
      state.orderB = (await app.locator('main').innerText()).match(/SO-\d+/)?.[0];
      save();
      await pause(1500);
    }, { critical: true });

    await step('orders-account', async () => {
      await tap(page, app.getByRole('link', { name: 'Orders' }).last());
      await expect(app.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await say(page, 'The Orders tab lists every order with its live status');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await expect(app.getByRole('heading', { name: 'Account' })).toBeVisible();
      await say(page, 'Account: what the shop owes, its credit limit and how much credit is still available');
      await pause(3500);
    });
  },
});

// ----------------------------------------------------------------------------- chapter 6
async function approveIfHeld(E) {
  const { page, tap, expect } = E;
  const approve = page.getByRole('button', { name: 'Approve', exact: true });
  if (await approve.isVisible().catch(() => false)) {
    await tap(page, approve);
    await tap(page, page.getByRole('button', { name: 'Approve', exact: true }).last());
    await expect(page.getByText('Order approved.').first()).toBeVisible();
    return true;
  }
  return false;
}

chapters.push({
  n: 6, slug: 'office-orders', title: 'Orders in the office',
  subtitle: 'The distributor sees the retailer\'s orders at once, with checks and a full history.',
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state } = E;
    await step('login', async () => {
      await say(page, 'Back in the staff app, the owner signs in', 2500);
      await staffLogin(E);
    }, { critical: true });
    await step('list', async () => {
      await E.open('Orders', '/orders');
      await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: state.orderA })).toBeVisible();
      await say(page, 'Both portal orders are already here, filterable by status, source, route and retailer');
      await pause(3500);
      await point(page, page.getByRole('tab', { name: 'On hold' }));
      await say(page, 'Orders that exceed a credit limit, a discount cap, or look like duplicates wait under "On hold" for an approver');
      await pause(3500);
    });
    await step('detail', async () => {
      await tap(page, page.getByRole('link', { name: state.orderA }));
      await expect(page.getByRole('heading', { name: state.orderA })).toBeVisible();
      const approved = await approveIfHeld(E);
      await say(page, approved
        ? 'This order was held for review (the reason is shown at the top: here a possible duplicate), so the owner checks it and approves'
        : 'Order detail: products with units, prices, tax and totals. It passed the credit and duplicate checks, so it was accepted automatically');
      await pause(4000);
      await point(page, page.getByRole('heading', { name: 'History' }));
      await say(page, 'Every status change is kept in the order history');
      await page.mouse.wheel(0, 400);
      await pause(3500);
    });
    await step('order-b-check', async () => {
      // normally accepted at once; if the platform held it (e.g. duplicate check), approve it so the tour can go on
      await go(E, '/orders');
      await tap(page, page.getByRole('link', { name: state.orderB }));
      await expect(page.getByRole('heading', { name: state.orderB })).toBeVisible();
      if (await approveIfHeld(E)) {
        await say(page, 'The second order was held as a possible duplicate; the approver confirms it is genuine and accepts it');
        await pause(3500);
      }
    });
  },
});

// ----------------------------------------------------------------------------- chapter 7
chapters.push({
  n: 7, slug: 'warehouse-picking', title: 'Warehouse picking',
  subtitle: 'Accepted orders become pick tasks; shortages are recorded, not hidden.',
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, typeInto } = E;
    await step('login', async () => {
      await say(page, 'A warehouse user signs in (here the owner, who can do every job)', 2500);
      await staffLogin(E);
    }, { critical: true });
    await step('pick-a', async () => {
      await E.open('Pick queue', '/pick-tasks');
      await expect(page.getByRole('heading', { name: 'Pick queue' })).toBeVisible();
      await expect(page.getByRole('link', { name: state.orderA })).toBeVisible();
      await say(page, 'Every accepted order becomes a pick task, oldest first');
      await pause(2500);
      await tap(page, page.getByRole('link', { name: state.orderA }));
      await tap(page, page.getByRole('button', { name: 'Start picking' }));
      await expect(page.getByText('Picking started.').first()).toBeVisible();
      await say(page, 'The picker records what was really taken from the shelf, line by line');
      await tap(page, page.getByRole('button', { name: 'Pick the full quantity of Cola 250 ml' }));
      await tap(page, page.getByRole('button', { name: 'Record Cola 250 ml' }));
      await expect(page.getByText('Recorded', { exact: true }).first()).toBeVisible();
      await say(page, 'Biscuits: only 10 of 12 found - a short pick needs a reason');
      await typeInto(page, page.getByLabel('Picked quantity for Biscuits 100 g'), '10');
      const reason = page.getByLabel('Why less was picked (Biscuits 100 g)');
      await point(page, reason);
      await reason.selectOption({ label: 'Out of stock' });
      await tap(page, page.getByRole('button', { name: 'Record Biscuits 100 g' }));
      await tap(page, page.getByRole('button', { name: 'Pick the full quantity of Drinking water 500 ml' }));
      await tap(page, page.getByRole('button', { name: 'Record Drinking water 500 ml' }));
      await expect(page.getByText('3 of 3 lines recorded')).toBeVisible();
      await say(page, 'All lines recorded. The missing quantity returns to available stock and is logged as a discrepancy');
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Complete and pack' }));
      await expect(page.getByText('Task packed. The order is ready for a trip.').first()).toBeVisible();
      await pause(2500);
    }, { critical: true });
    await step('pick-b', async () => {
      await say(page, 'The second order is picked and packed the same way, in full');
      await go(E, '/pick-tasks');
      await tap(page, page.getByRole('link', { name: state.orderB }));
      await tap(page, page.getByRole('button', { name: 'Start picking' }));
      await expect(page.getByText('Picking started.').first()).toBeVisible();
      for (const n of ['Rice 1 kg', 'Soybean oil 1 L']) {
        await tap(page, page.getByRole('button', { name: 'Pick the full quantity of ' + n }));
        await tap(page, page.getByRole('button', { name: 'Record ' + n }));
        await pause(700);
      }
      await expect(page.getByText('2 of 2 lines recorded')).toBeVisible();
      await tap(page, page.getByRole('button', { name: 'Complete and pack' }));
      await expect(page.getByText('Task packed. The order is ready for a trip.').first()).toBeVisible();
      await pause(1500);
    }, { critical: true });
    await step('discrepancy', async () => {
      await E.open('Discrepancies', '/discrepancies');
      await expect(page.getByRole('heading', { name: 'Discrepancies' }).first()).toBeVisible();
      await say(page, 'The Discrepancies screen lists the short pick, so stock differences are decided on, never lost');
      await pause(4000);
      const resolve = page.getByRole('button', { name: /Resolve/ }).first();
      if (await resolve.isVisible().catch(() => false)) await point(page, resolve);
    });
  },
});

// ----------------------------------------------------------------------------- chapter 8
chapters.push({
  n: 8, slug: 'dispatch-delivery', title: 'Dispatch and delivery',
  subtitle: 'Plan a trip, hand it to the driver, deliver - even without network.',
  async run(E) {
    const { page, context, say, tap, point, pause, expect, step, state, save, typeInto, URLS, readSmsCode } = E;
    await step('login', async () => {
      await say(page, 'The dispatcher signs in', 2000);
      await staffLogin(E);
    }, { critical: true });
    await step('plan', async () => {
      await E.open('Trips', '/trips');
      await expect(page.getByRole('heading', { name: 'Delivery trips' })).toBeVisible();
      await say(page, 'Dispatch: plan a trip on a route, choose the driver and the packed orders to load');
      await pause(2000);
      await go(E, '/trips/new');
      await expect(page.getByRole('heading', { name: 'Plan a trip' })).toBeVisible();
      await choose(E, page.getByLabel('Route'), 'Route 1');
      await choose(E, page.getByLabel('Driver'), 'Demo Driver');
      await expect(page.getByRole('checkbox', { name: new RegExp(state.orderA) })).toBeVisible();
      await tap(page, page.getByRole('checkbox', { name: new RegExp(state.orderA) }));
      await tap(page, page.getByRole('checkbox', { name: new RegExp(state.orderB) }));
      await tap(page, page.getByRole('button', { name: 'Plan trip' }));
      await expect(page.getByText('Trip planned.').first()).toBeVisible();
      await say(page, 'Trip planned with two stops. Nothing leaves the warehouse until the trip is dispatched');
      await pause(3000);
      await tap(page, page.getByRole('button', { name: 'Dispatch', exact: true }));
      await tap(page, page.getByRole('button', { name: 'Dispatch trip', exact: true }));
      await expect(page.getByText('Trip dispatched.').first()).toBeVisible();
      state.trip = (await page.getByRole('heading', { name: /^TR-\d+/ }).first().innerText()).trim();
      save();
      await say(page, `${state.trip} is dispatched: the orders are on the road and the stock has left the warehouse`);
      await pause(3000);
    }, { critical: true });

    await step('driver', async () => {
      await say(page, 'The driver uses the delivery app on a phone (an installable web app)');
      await clearSession(E);
      const app = await E.openPhone(URLS.STAFF, '/delivery', 'Delivery app - driver (phone)');
      await tap(page, app.getByRole('tab', { name: 'Phone' }));
      await typeInto(page, app.getByLabel('Phone number'), DRIVER_PHONE);
      await tap(page, app.getByRole('button', { name: 'Send code' }));
      await app.getByLabel('6-digit code').waitFor();
      await say(page, 'The driver signs in with a phone number and an SMS code');
      await typeInto(page, app.getByLabel('6-digit code'), readSmsCode(DRIVER_PHONE));
      await tap(page, app.getByRole('button', { name: 'Verify and sign in' }));
      await expect(app.getByRole('heading', { name: 'My trip' })).toBeVisible();
      await expect(app.getByText('0 of 2 stops done')).toBeVisible();
      await say(page, 'The trip appears with two stops, one per order. The app keeps working when the network does not');
      await pause(3500);

      const stopLink = (no) => app.getByRole('link', { name: new RegExp(no) }).first();
      await tap(page, stopLink(state.orderA));
      await expect(app.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
      await say(page, 'First stop: for each product the driver confirms delivered, short or refused. Here everything arrives');
      await pause(3500);
      await typeInto(page, app.getByLabel('Received by (optional)'), 'Mr. Karim');
      await tap(page, app.getByRole('button', { name: 'Confirm delivery' }));
      await expect(app.getByText(/INV-\d+/).first()).toBeVisible();
      await say(page, 'Delivery confirmed. The system posts the invoice automatically');
      await pause(3500);

      await tap(page, app.getByRole('button', { name: 'Collect payment' }));
      await typeInto(page, app.getByLabel('Amount'), '1000');
      await say(page, 'The driver also collects BDT 1,000 in cash on the spot; the office verifies it later');
      await tap(page, app.getByRole('button', { name: 'Record payment' }));
      await pause(2500);
      state.collected = true;
      save();

      await tap(page, app.getByRole('link', { name: 'My trip' }).first());
      await expect(app.getByText('1 of 2 stops done')).toBeVisible();
      await tap(page, stopLink(state.orderB));
      await expect(app.getByRole('button', { name: 'Confirm delivery' })).toBeVisible();
      await say(page, 'Second stop: the van is in a basement with no signal - the phone goes offline');
      await context.setOffline(true);
      await expect(app.getByText('Offline', { exact: true })).toBeVisible();
      await pause(3000);
      await tap(page, app.getByRole('button', { name: 'Confirm delivery' }));
      await expect(app.getByText('Waiting to sync').first()).toBeVisible();
      await say(page, 'The delivery is saved on the phone and marked "Waiting to sync". Nothing is lost');
      await pause(4000);
      await say(page, 'Signal is back: the phone sends the saved delivery by itself, with a key so it can never be applied twice');
      await context.setOffline(false);
      await expect(app.getByText('Online', { exact: true })).toBeVisible();
      await expect(app.getByText('Waiting to sync')).toHaveCount(0, { timeout: 40000 });
      await expect(app.getByText(/INV-\d+/).first()).toBeVisible({ timeout: 40000 });
      await say(page, 'Synced: the offline delivery now has its invoice too');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'My trip' }).first());
      await expect(app.getByText('2 of 2 stops done')).toBeVisible();
      await say(page, 'All stops are done. Back at the depot the driver reports the trip as returned, and the warehouse checks the goods in');
      await tap(page, app.getByRole('button', { name: 'Back at warehouse' }).first());
      await tap(page, app.getByRole('button', { name: 'Back at warehouse' }).last());
      await pause(3500);
    }, { critical: true });
  },
});

// ----------------------------------------------------------------------------- chapter 10
chapters.push({
  n: 10, slug: 'money', title: 'Money: payments, balances, statements',
  subtitle: 'Deliveries become receivables; payments are verified and reduce the balance.',
  usePortalSession: true,
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, typeInto, URLS } = E;
    await step('login', async () => {
      await say(page, 'Back office: the owner signs in', 2000);
      await staffLogin(E);
    }, { critical: true });
    await step('balances', async () => {
      await E.open('Receivables', '/receivables/balances');
      await expect(page.getByRole('heading', { name: 'Receivables' }).first()).toBeVisible();
      await expect(page.getByRole('link', { name: /Demo Shop/ }).first()).toBeVisible();
      await say(page, 'Receivables: Demo Shop now owes the value of both delivered invoices, shown against its credit limit');
      await pause(4500);
    });
    await step('payments', async () => {
      await E.open('Payments', '/payments');
      await expect(page.getByRole('heading', { name: 'Payments', exact: true })).toBeVisible();
      if (state.collected) {
        await say(page, 'The cash the driver collected waits here for verification by a second person - not the collector');
        await pause(3500);
        await tap(page, page.getByRole('button', { name: /^Verify/ }).first());
        await tap(page, page.getByRole('button', { name: /^Verify$/ }).last());
        await expect(page.getByText(/verified\./).first()).toBeVisible();
        await say(page, 'Verified: the payment is posted to the retailer\'s ledger and reduces what the shop owes');
        await pause(3500);
      }
      await tap(page, page.getByRole('button', { name: 'Record payment' }).first());
      const dlg = page.getByRole('dialog');
      await typeInto(page, dlg.getByRole('searchbox', { name: 'Find a retailer' }), 'Demo');
      const retailer = dlg.getByLabel('Retailer', { exact: true });
      await expect.poll(async () => retailer.locator('option').count()).toBeGreaterThan(1);
      await point(page, retailer);
      await retailer.selectOption({ index: 1 });
      await choose(E, dlg.getByLabel('Method'), 'Bank transfer');
      await typeInto(page, dlg.getByLabel('Amount'), '500');
      await say(page, 'The accountant can also record a payment received, for example a bank transfer');
      await tap(page, dlg.getByRole('button', { name: 'Record payment' }));
      await expect(page.getByText(/recorded\./).first()).toBeVisible();
      await pause(3000);
    });
    await step('statement', async () => {
      await E.open('Receivables', '/receivables/balances');
      await expect(page.getByRole('link', { name: /Demo Shop/ }).first()).toBeVisible();
      await say(page, 'The balance has dropped after the payments');
      await pause(3000);
      await tap(page, page.getByRole('link', { name: /Statement/ }).first());
      await expect(page.getByRole('heading', { name: /Statement/ }).first()).toBeVisible();
      await say(page, 'The statement lists every invoice and payment with a running balance');
      await pause(4500);
    });
    await step('audit', async () => {
      await E.open('Audit log', '/audit-log');
      await expect(page.getByRole('heading', { name: 'Audit log' }).first()).toBeVisible();
      await say(page, 'The audit log records who did what and when - orders, payments, stock');
      await pause(4000);
    });
    await step('retailer-view', async () => {
      await say(page, 'And the retailer sees the same facts on the phone');
      const app = await E.openPhone(URLS.PORTAL, '/orders', 'Retailer portal - Demo Shop (phone)');
      await expect(app.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await expect(app.getByText('Delivered').first()).toBeVisible();
      await say(page, 'Both orders show their final status - one reads "some items not delivered" because of the short pick');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await expect(app.getByRole('heading', { name: 'Account' })).toBeVisible();
      await say(page, 'Account: the balance owed after the delivery and the payments');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'See the statement' }));
      await expect(app.getByRole('heading', { name: 'Statement' })).toBeVisible();
      await say(page, 'The retailer\'s own statement matches the distributor\'s ledger');
      await pause(4500);
    });
  },
});

chapters.push({
  n: 12, slug: 'closing', title: 'Closing',
  subtitle: 'What you saw, and what is still to do.',
  async run(E) {
    const { page, card, hideCard, say } = E;
    await card(page, 'What you saw',
      'A retailer\'s phone order, warehouse picking, dispatch, an offline-capable delivery app, payments, balances, statements and an audit trail - one connected flow.', 9000);
    await hideCard(page);
    await card(page, 'Honest status',
      'Demo on local test data. Not yet deployed; load and security testing still to do.', 9000);
  },
});

chapters.sort((a, b) => a.n - b.n);
let num = 0;
for (const ch of chapters) if (ch.n >= 1 && ch.n < 12) ch.num = ++num;
