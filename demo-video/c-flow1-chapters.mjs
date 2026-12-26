// Chapters 0, 1, 5, 6, 7 of version C. Each runs in its own browser context and becomes its own video.
import fs from 'node:fs';
import path from 'node:path';
import { api, OWNER, STAFF } from './c-flow1-api.mjs';
import { prepOfficeOrders, restoreCredit, cleanupLeftovers, settleOldPayments, RT } from './c-flow1-prep.mjs';

export const PICKER = { email: 'flow1-picker@synthetic-001.local', password: 'Flow1-demo-password-1', name: 'Flow1 Picker Rahim' };
export const PORTAL_PHONE = '+8801729816111'; // RT001 Shop 1
export const chapters = [];

// ----------------------------------------------------------------------------- shared helpers
export async function staffLogin(E, who = OWNER) {
  const { page, URLS, typeInto, tap, expect } = E;
  await page.goto(URLS.STAFF + '/login');
  await typeInto(page, page.getByRole('textbox', { name: 'Email' }), who.email);
  await typeInto(page, page.getByLabel('Password', { exact: true }), who.password);
  const welcome = page.getByRole('heading', { name: /Welcome/ });
  const signIn = page.getByRole('button', { name: 'Sign in', exact: true });
  await tap(page, signIn);
  // the platform throttles repeated sign-ins ("Too many tries"): wait it out and press again
  for (let i = 0; i < 6; i++) {
    const throttled = page.getByText(/Too many tries/);
    await welcome.or(throttled).first().waitFor({ timeout: 15000 }).catch(() => {});
    if (await welcome.isVisible().catch(() => false)) return;
    await page.waitForTimeout(25000);
    await signIn.click().catch(() => {});
  }
  await expect(welcome).toBeVisible();
}
export const go = (E, p) => E.page.goto(E.URLS.STAFF + p);

// ----------------------------------------------------------------------------- chapter 0
chapters.push({
  n: 0, slug: 'intro', title: 'Distributor Platform - complete feature tour',
  async run(E) {
    const { page, card, hideCard } = E;
    const list = [
      'Overview', 'Setup and people', 'Master data', 'Stock and warehouse', 'Retailer portal', 'Orders in the office',
      'Warehouse picking', 'Dispatch and delivery', 'Returns', 'Money', 'Control and reports', 'Closing',
    ].map((l, i) => `<span style="display:inline-block;width:48%;text-align:left;font-size:30px;line-height:1.75"><b style="color:#7fb0ff;display:inline-block;width:52px">${i + 1}</b>${l}</span>`);
    await card(page, 'What you will see: the complete tour',
      list.join('')
      + '<br><br><span style="font-size:24px;opacity:.8">Every screen is real, on a local test environment with sample data. Captions explain each step.</span>', 10000);
    await hideCard(page);
  },
});

// ----------------------------------------------------------------------------- chapter 1
chapters.push({
  n: 1, slug: 'overview', title: 'Overview',
  subtitle: 'The owner\'s home screen, languages, notifications and the setup checklist.',
  async run(E) {
    const { page, say, tap, point, pause, expect, step } = E;
    await step('login', async () => {
      await say(page, 'The owner signs in to the staff web app with e-mail and password', 3000);
      await staffLogin(E);
    }, { critical: true });
    await step('dashboard', async () => {
      await say(page, 'The dashboard shows the day at a glance: orders today, deliveries, orders on hold, open discrepancies');
      await pause(2000);
      await point(page, page.getByText('Receivables outstanding'));
      await say(page, 'Money figures too: what retailers owe, who is over their credit limit, payments waiting to be verified');
      await pause(2000);
      await point(page, page.getByRole('heading', { name: 'Orders by status' }));
      await say(page, 'A chart and a pending-work list show what needs attention first');
      await page.mouse.wheel(0, 380);
      await pause(3000);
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
      await E.open('Setup checklist', '/onboarding');
      await expect(page.getByRole('heading', { name: 'Setup checklist' })).toBeVisible();
      await say(page, 'A setup checklist guides a new distributor: warehouse, products, prices, routes, retailers, team, opening stock - then go live');
      await pause(4500);
    });
  },
});

// ----------------------------------------------------------------------------- chapter 5
async function addToCart(E, app, productName, unitLabel, qty) {
  const { page, tap, typeInto, pause } = E;
  const cardEl = app.locator('li, article').filter({ has: app.getByRole('heading', { name: productName, exact: true }) }).first();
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
  subtitle: 'A shop owner orders, tracks and pays from the phone: no password, prices and stock live.',
  portalSession: process.env.REUSE_PORTAL === '1',
  async prep() { await cleanupLeftovers([RT.RT001]); await settleOldPayments(); },
  async run(E) {
    const { page, say, tap, point, pause, expect, step, typeInto, state, save, URLS, readSmsCode } = E;
    let app;
    const mainText = async () => app.locator('main').innerText();
    await step('login', async () => {
      await say(page, 'The shop owner opens the portal on a phone. No password to remember: a 6-digit code arrives by SMS');
      app = await E.openPhone(URLS.PORTAL, '/', 'Retailer portal - Shop 1 (phone)');
      const phoneInput = app.getByLabel('Phone number');
      const hello = app.getByRole('heading', { name: /Hello/ });
      await phoneInput.or(hello).first().waitFor();
      if (await phoneInput.isVisible()) {
        await typeInto(page, phoneInput, PORTAL_PHONE);
        await tap(page, app.getByRole('button', { name: 'Send code' }));
        await app.getByLabel('6-digit code').waitFor();
        await say(page, 'The code is read from the SMS and typed in');
        await typeInto(page, app.getByLabel('6-digit code'), readSmsCode(PORTAL_PHONE));
        await tap(page, app.getByRole('button', { name: 'Verify and sign in' }));
      }
      await expect(hello).toBeVisible();
      await say(page, 'Signed in. The shop sees its own balance and credit limit, and can reorder in two taps');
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

    await step('catalogue-order', async () => {
      await tap(page, app.getByRole('link', { name: 'Browse the catalogue' }));
      await expect(app.getByRole('heading', { name: 'Product 3', exact: true })).toBeVisible();
      await say(page, 'The catalogue shows the shop\'s own prices, the units (pieces and cases) and whether stock is available');
      await pause(3000);
      await tap(page, app.getByRole('button', { name: 'General' }));
      await say(page, 'Categories narrow the list, and the search box finds a product by name or code');
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'All' }));
      // a scheme (offer) shows on the product card when one applies; only shown if the data has one
      const offer = app.getByRole('list', { name: 'Offers' }).first();
      if (await offer.isVisible().catch(() => false)) {
        await say(page, 'Offers from the distributor, such as a percentage off from a minimum quantity, are shown right on the product');
        await offer.scrollIntoViewIfNeeded();
        await point(page, offer);
        await pause(2500);
        await page.evaluate(() => window.scrollTo(0, 0));
        await app.locator('body').evaluate(() => window.scrollTo(0, 0));
      }
      state.qtyA = 8 + Math.floor(Math.random() * 30); // an identical repeat order within 10 minutes would be held as a duplicate
      save();
      await say(page, `Adding to the cart: 2 cases of Product 3 and ${state.qtyA} pieces of Product 4`);
      await addToCart(E, app, 'Product 3', 'CASE', 2);
      await addToCart(E, app, 'Product 4', 'PC', state.qtyA);
      await tap(page, app.getByRole('link', { name: /^Cart/ }));
      await expect(app.getByRole('heading', { name: 'Your cart' })).toBeVisible();
      await say(page, 'The cart shows prices, any discount and tax before anything is ordered');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'Go to checkout' }));
      await expect(app.getByRole('heading', { name: 'Place your order' })).toBeVisible();
      await say(page, 'Checkout: one tap places the order. If the network hiccups, a retry never creates it twice');
      await pause(2500);
      await tap(page, app.getByRole('button', { name: 'Place order' }));
      await expect(app.getByRole('heading', { name: 'Order placed' })).toBeVisible();
      state.portalOrder = (await mainText()).match(/SO-\d+/)?.[0];
      save();
      await say(page, `Order ${state.portalOrder} is placed and visible to the distributor immediately`);
      await pause(2500);
    }, { critical: true });

    await step('orders-timeline', async () => {
      await tap(page, app.getByRole('link', { name: 'Track this order' }));
      await expect(app.getByRole('heading', { name: 'Where is my order?' })).toBeVisible();
      await say(page, 'The order page shows where the order is, step by step, and what is in it');
      await pause(3500);
      await page.mouse.wheel(0, 0);
      await tap(page, app.getByRole('link', { name: 'Orders' }).last());
      await expect(app.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await say(page, 'The Orders tab lists every order with its live status. A filter shows only delivered, cancelled and so on');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: state.portalOrder }));
      await expect(app.getByRole('heading', { name: state.portalOrder })).toBeVisible();
      await pause(1500);
    });

    await step('reorder', async () => {
      await tap(page, app.getByRole('link', { name: 'Orders' }).last());
      await expect(app.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await say(page, 'A previous order can be repeated with one tap: "Order again" refills the cart');
      await tap(page, app.getByRole('button', { name: /^Order again: SO-000001/ }));
      await expect(app.getByRole('heading', { name: 'Your cart' })).toBeVisible();
      await pause(3000);
      await say(page, 'The shop changes a quantity if it wants to, then orders');
      const qty = app.getByLabel(/^Quantity:/).first();
      await typeInto(page, qty, String(3 + Math.floor(Math.random() * 9)));
      await page.keyboard.press('Tab');
      await pause(2500);
      await tap(page, app.getByRole('link', { name: 'Go to checkout' }));
      await tap(page, app.getByRole('button', { name: 'Place order' }));
      await expect(app.getByRole('heading', { name: 'Order placed' })).toBeVisible();
      state.portalOrder2 = (await mainText()).match(/SO-\d+/)?.[0];
      save();
      await pause(2000);
    });

    await step('account', async () => {
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await expect(app.getByRole('heading', { name: 'Account' })).toBeVisible();
      await say(page, 'Account: what the shop owes, its credit limit and how much credit is still available');
      await pause(4000);
      await tap(page, app.getByRole('link', { name: 'See the statement' }));
      await expect(app.getByRole('heading', { name: 'Statement' })).toBeVisible();
      await say(page, 'The statement lists every invoice and payment with a running balance');
      await pause(3500);
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await tap(page, app.getByRole('link', { name: 'Invoices' }).first());
      await expect(app.getByRole('heading', { name: 'Invoices' })).toBeVisible();
      await say(page, 'Every invoice is kept here, with the order it belongs to');
      await pause(3500);
    });

    await step('payment', async () => {
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await tap(page, app.getByRole('link', { name: 'My payments' }));
      await expect(app.getByRole('heading', { name: 'My payments' })).toBeVisible();
      await say(page, 'Paid by bank transfer or mobile wallet? The shop tells the distributor with "I paid"');
      await tap(page, app.getByRole('link', { name: 'I paid' }).first());
      await expect(app.getByRole('heading', { name: 'I paid' })).toBeVisible();
      await typeInto(page, app.getByLabel('Amount paid'), '1000');
      await say(page, 'Amount, how it was paid, and the bank reference - the distributor will check it against the bank');
      state.payRef = 'TRX-FLOW1-' + state.runId;
      await typeInto(page, app.getByLabel('Transaction reference'), state.payRef);
      await pause(2000);
      await page.keyboard.press('Tab'); // leave the field first: the form re-lays out on blur and would swallow the tap
      await pause(1200);
      await tap(page, app.getByRole('button', { name: 'Send to distributor' }));
      await expect(app.getByText('Being checked').first()).toBeVisible();
      await say(page, 'The payment is now "Being checked". The balance changes only after the distributor verifies it');
      await pause(4000);
    });

    await step('returns', async () => {
      await tap(page, app.getByRole('link', { name: 'Account' }).last());
      await tap(page, app.getByRole('link', { name: 'My returns' }));
      await expect(app.getByRole('heading', { name: 'My returns' })).toBeVisible();
      await say(page, 'If goods arrive damaged or wrong, the shop asks for a return of a delivered order');
      await tap(page, app.getByRole('link', { name: 'Request a return' }).first());
      await app.getByLabel('Which delivery is it from?').selectOption({ label: 'SO-000001' });
      await expect(app.getByRole('heading', { name: 'Which items?' })).toBeVisible();
      await pause(1500);
      await app.locator('main input[type="number"], main input[inputmode="numeric"]').first().waitFor();
      await typeInto(page, app.locator('main input[type="number"], main input[inputmode="numeric"]').first(), '2');
      await app.getByLabel('Why are you returning it?').selectOption({ label: 'Damaged' });
      await say(page, 'Which items, how many, their condition and the reason. The driver collects them on the next visit');
      await pause(2500);
      await page.keyboard.press('Tab');
      await pause(1200);
      await tap(page, app.getByRole('button', { name: 'Send return request' }));
      await expect(app.getByText('Requested', { exact: true }).first()).toBeVisible();
      await say(page, 'The request is now listed as "Requested" until the distributor approves it');
      await pause(2500);
      await app.getByText(/^Return requested/).waitFor({ state: 'hidden' }).catch(() => {});
    });

    await step('notifications', async () => {
      await tap(page, app.getByRole('link', { name: /^Notifications/ }).first());
      await expect(app.getByRole('heading', { name: 'Notifications', exact: true })).toBeVisible();
      await say(page, 'Notifications bring news about orders, deliveries, payments and returns');
      await pause(4000);
    });
  },
});

// ----------------------------------------------------------------------------- chapter 6

/** Be signed in as the owner: reuse the saved session, otherwise sign in the visible way. */
async function ensureOwner(E) {
  const { page, URLS, expect } = E;
  await page.goto(URLS.STAFF + '/');
  const welcome = page.getByRole('heading', { name: /Welcome/ });
  const email = page.getByRole('textbox', { name: 'Email' });
  await welcome.or(email).first().waitFor();
  if (await email.isVisible()) await staffLogin(E);
  else await expect(welcome).toBeVisible();
}

async function confirmDialog(E, name, reasonText) {
  const { page, tap, typeInto, expect } = E;
  const dlg = page.getByRole('dialog');
  await expect(dlg).toBeVisible();
  if (reasonText) await typeInto(page, dlg.getByRole('textbox'), reasonText);
  await E.pause(1200);
  await tap(page, dlg.getByRole('button', { name, exact: true }));
}

chapters.push({
  n: 6, slug: 'office-orders', title: 'Orders in the office',
  subtitle: 'Orders from every channel in one list: checks, approvals, rejections and a full history.',
  staffSession: true,
  async prep(state) { await prepOfficeOrders(state); },
  async cleanup() { await restoreCredit(); },
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, typeInto, save } = E;
    await step('login', async () => { await ensureOwner(E); }, { critical: true });

    await step('list', async () => {
      await E.open('Orders', '/orders');
      await expect(page.getByRole('heading', { name: 'Orders', exact: true })).toBeVisible();
      await expect(page.getByRole('link', { name: state.holdCredit })).toBeVisible();
      await say(page, 'The Orders screen lists every order, whether it came from the retailer portal or was typed in by staff');
      await pause(2500);
      await say(page, 'Tabs filter by status. Further filters narrow by source, route, who created it, or why it is held');
      await tap(page, page.getByRole('tab', { name: 'Accepted' }));
      await pause(2500);
      const source = page.getByLabel('Source');
      await point(page, source);
      await source.selectOption({ label: 'Retailer portal' });
      await pause(3000);
      await source.selectOption({ label: 'All' });
      await tap(page, page.getByRole('tab', { name: 'All' }).first());
      await pause(1000);
    });

    await step('create', async () => {
      await tap(page, page.getByRole('link', { name: 'New order' }).last());
      await expect(page.getByRole('heading', { name: 'New order' })).toBeVisible();
      await say(page, 'Staff can also take an order for a retailer, for example by phone: choose the route and the shop');
      await page.getByLabel('Route').selectOption({ label: 'Route 2' });
      await pause(1500);
      await tap(page, page.getByRole('button', { name: /RT003/ }));
      await say(page, 'Then add the products with their units and quantities');
      await typeInto(page, page.getByLabel('Add a product'), 'Product 5');
      await tap(page, page.getByRole('button', { name: /SKU-005/ }));
      await typeInto(page, page.getByLabel('Add a product'), 'Product 6');
      await tap(page, page.getByRole('button', { name: /SKU-006/ }));
      await pause(1500);
      const unit = page.getByLabel('Unit').first();
      await expect(unit).toBeVisible();
      await point(page, unit);
      await unit.selectOption({ label: 'CASE' });
      const qty = page.getByLabel('Quantity').first();
      await typeInto(page, qty, String(2 + Math.floor(Math.random() * 3)));
      await typeInto(page, page.getByLabel('Quantity').nth(1), String(10 + Math.floor(Math.random() * 25)));
      await pause(1500);
      await page.getByLabel('Note').fill('Phone order, deliver tomorrow morning');
      await say(page, 'Submitting checks the credit limit, discounts and duplicates in one go. This order passes and is accepted');
      await tap(page, page.getByRole('button', { name: 'Submit order' }));
      await expect(page.getByRole('heading', { name: /^SO-\d+/ })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, 0));
      state.staffOrder = (await page.getByRole('heading', { name: /^SO-\d+/ }).first().innerText()).trim();
      save();
      await pause(3500);
    }, { critical: true });

    await step('hold-approve', async () => {
      await E.open('Orders', '/orders');
      await tap(page, page.getByRole('tab', { name: 'On hold' }));
      await expect(page.getByRole('link', { name: state.holdCredit })).toBeVisible();
      await say(page, 'Some orders wait under "On hold": a credit limit that would be exceeded, a discount above the cap, or a possible duplicate');
      await pause(3500);
      await tap(page, page.getByRole('link', { name: state.holdCredit }));
      await expect(page.getByRole('heading', { name: state.holdCredit })).toBeVisible();
      await point(page, page.getByRole('heading', { name: 'Why this order is on hold' }));
      await say(page, 'This shop has a small credit limit and this order is larger, so the system holds it and shows exactly why');
      await pause(4500);
      await say(page, 'An approver decides. Here the shop confirmed it will pay, so the order is approved with a note');
      await tap(page, page.getByRole('button', { name: 'Approve', exact: true }).first());
      await confirmDialog(E, 'Approve', 'Shop confirmed payment by phone');
      await expect(page.getByText('Order approved.').first()).toBeVisible();
      await expect(page.getByText('Accepted', { exact: true }).first()).toBeVisible();
      await pause(3000);
    }, { critical: true });

    await step('reject', async () => {
      await E.open('Order review', '/orders/review');
      await expect(page.getByRole('heading', { name: 'Order review' })).toBeVisible();
      await expect(page.getByText(state.dupHeld).first()).toBeVisible();
      await say(page, 'The Order review screen is the approver\'s inbox. This one looks like the same order placed twice a minute apart');
      await pause(3500);
      await tap(page, page.getByRole('listitem').filter({ hasText: state.dupHeld }).getByRole('link', { name: 'Open' }));
      await expect(page.getByRole('heading', { name: state.dupHeld })).toBeVisible();
      await say(page, 'Rejecting needs a written reason, so the retailer and the audit trail know why');
      await tap(page, page.getByRole('button', { name: 'Reject', exact: true }).first());
      await confirmDialog(E, 'Reject', 'Duplicate of the order placed a minute earlier');
      await expect(page.getByText('Order rejected.').first()).toBeVisible();
      await pause(3000);
    });

    await step('cancel', async () => {
      await go(E, '/orders/' + state.dupFirstId);
      await expect(page.getByRole('heading', { name: state.dupFirst })).toBeVisible();
      await say(page, 'An accepted order can still be cancelled; the reserved stock goes back to the shelf. A reason is required');
      await pause(2500);
      await tap(page, page.getByRole('button', { name: 'Cancel order' }).first());
      await confirmDialog(E, 'Cancel order', 'Retailer asked to cancel');
      await expect(page.getByText('Order cancelled.').first()).toBeVisible();
      await point(page, page.getByRole('heading', { name: 'History' }));
      await say(page, 'Every change is kept in the order history: what, when, and the reason');
      await page.mouse.wheel(0, 500);
      await pause(4500);
    });
  },
});

// ----------------------------------------------------------------------------- chapter 7
chapters.push({
  n: 7, slug: 'warehouse-picking', title: 'Warehouse picking',
  subtitle: 'Accepted orders become pick tasks; shortages are recorded and decided on, never hidden.',
  staffSession: true,
  async run(E) {
    const { page, say, tap, point, pause, expect, step, state, typeInto } = E;
    await step('login', async () => { await ensureOwner(E); }, { critical: true });

    // the order that will be picked with one short line
    const ord = (await api('GET', `/orders?q=${encodeURIComponent(state.staffOrder)}&limit=5`)).body.items.find((o) => o.orderNo === state.staffOrder);
    const full = (await api('GET', `/orders/${ord.id}`)).body;
    const lineQty = Object.fromEntries(full.lines.map((l) => [l.productName, l.quantityBase]));

    await step('queue', async () => {
      await E.open('Pick queue', '/pick-tasks');
      await expect(page.getByRole('heading', { name: 'Pick queue' })).toBeVisible();
      await expect(page.getByRole('link', { name: state.staffOrder })).toBeVisible();
      await say(page, 'Every accepted order automatically becomes a pick task for the warehouse, oldest first');
      await pause(3000);
      await say(page, 'Tabs show what is waiting, being picked, or already packed. Filters narrow by picker, warehouse and route');
      await tap(page, page.getByRole('tab', { name: 'Packed' }));
      await pause(2200);
      await tap(page, page.getByRole('tab', { name: 'Waiting' }));
      await expect(page.getByRole('link', { name: state.staffOrder })).toBeVisible();
      await pause(1500);
    }, { critical: true });

    await step('assign', async () => {
      await say(page, 'A manager can hand a task to a named picker: here the approved order goes to Rahim');
      const row = page.getByRole('row').filter({ hasText: state.holdCredit });
      await tap(page, row.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: 'Assign' }));
      const dlg = page.getByRole('dialog');
      await expect(dlg).toBeVisible();
      await point(page, dlg.getByLabel('Person'));
      await dlg.getByLabel('Person').selectOption({ label: PICKER.name });
      await pause(1200);
      await tap(page, dlg.getByRole('button', { name: 'Assign', exact: true }));
      await expect(page.getByText('Task assigned.').first()).toBeVisible();
      await pause(3000);
    });

    await step('pick', async () => {
      await tap(page, page.getByRole('link', { name: state.staffOrder }));
      await tap(page, page.getByRole('button', { name: 'Start picking' }));
      await expect(page.getByText('Picking started.').first()).toBeVisible();
      await say(page, 'Picking starts. The picker records what was really taken from the shelf, line by line');
      await pause(2500);
      await tap(page, page.getByRole('button', { name: 'Pick the full quantity of Product 5' }));
      await tap(page, page.getByRole('button', { name: 'Record Product 5' }));
      await expect(page.getByText('Recorded', { exact: true }).first()).toBeVisible();
      const want = lineQty['Product 6'];
      await say(page, `Product 6: ${want} were ordered but only ${want - 2} are on the shelf. A short pick needs a reason`);
      await typeInto(page, page.getByLabel('Picked quantity for Product 6'), String(want - 2));
      const reason = page.getByLabel('Why less was picked (Product 6)');
      await point(page, reason);
      await reason.selectOption({ label: 'Out of stock' });
      await tap(page, page.getByRole('button', { name: 'Record Product 6' }));
      await expect(page.getByText('2 of 2 lines recorded')).toBeVisible();
      await say(page, 'All lines are recorded. The missing quantity goes back to available stock and a discrepancy is logged');
      await pause(2000);
      await tap(page, page.getByRole('button', { name: 'Complete and pack' }));
      await expect(page.getByText('Task packed. The order is ready for a trip.').first()).toBeVisible();
      await pause(3000);
    }, { critical: true });

    await step('discrepancy', async () => {
      await E.open('Discrepancies', '/discrepancies');
      await expect(page.getByRole('heading', { name: 'Discrepancies' }).first()).toBeVisible();
      const row = page.getByRole('row').filter({ hasText: 'Product 6' }).filter({ hasText: 'Short pick' }).filter({ hasText: 'Open' }).first();
      await expect(row).toBeVisible();
      await say(page, 'The Discrepancies screen lists the short pick, so stock differences are decided on and never lost');
      await point(page, row);
      await pause(3000);
      await tap(page, row.getByRole('button').last());
      await tap(page, page.getByRole('menuitem', { name: /Resolve/ }));
      const dlg = page.getByRole('dialog');
      await expect(dlg).toBeVisible();
      await say(page, 'A manager records what was done about it: written off, found, charged to staff, supplier claim or no action');
      await dlg.getByLabel('Resolution').selectOption({ label: 'Written off' });
      await typeInto(page, dlg.getByLabel('Note'), 'Counted the shelf: 2 pieces missing, written off');
      await pause(1500);
      await tap(page, dlg.getByRole('button', { name: 'Resolve', exact: true }));
      await expect(page.getByText('Discrepancy resolved.').first()).toBeVisible();
      await say(page, 'The discrepancy is now marked Resolved, and the decision stays on record');
      await pause(3500);
    });
  },
});
chapters.sort((a, b) => a.n - b.n);
