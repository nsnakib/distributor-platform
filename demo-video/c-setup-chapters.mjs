// Chapters 2, 3, 4 of version C: setup and people, master data, stock and warehouse.
import fs from 'node:fs';
import path from 'node:path';
import { STAFF, OWNER, FILES, staffLogin, staffLogout, openPage, choose, showCsv, dialog, gotoKeepCaption } from './c-setup-lib.mjs';

export const chapters = [];
const MAILPIT = 'http://localhost:8025';

// ============================================================================ chapter 2
chapters.push({
  n: 2, slug: 'setup-people', title: 'Company setup and people',
  subtitle: 'Business settings, who can do what, and inviting a new team member.',
  async run(E) {
    const { page, say, tap, typeInto, point, pause, expect, step, state, save } = E;
    const take = state.take;
    const sita = { name: 'Sita Storekeeper', email: `setup-sita${take}@synthetic-001.local`, password: 'Sita-Store-2026!' };
    state.sita = sita; save();

    await step('login', async () => {
      await say(page, 'The owner signs in to the staff web app with e-mail and password', 3200);
      await staffLogin(E);
    }, { critical: true });

    await step('general', async () => {
      await say(page, 'First, the company settings. The business name, country, time zone and currency were fixed when the workspace was created', 4500);
      await openPage(E, null, '/settings/general');
      await expect(page.getByRole('heading', { name: 'General settings' })).toBeVisible();
      await pause(3000);
      await say(page, 'Document numbers get your own prefixes, and you choose the go-live date: the day real orders start', 4500);
      await point(page, page.getByLabel('Order number prefix'));
      await page.mouse.wheel(0, 500);
      await pause(2500);
      await point(page, page.getByLabel('Go-live date'));
      await pause(1500);
    });

    await step('ordering', async () => {
      await openPage(E, null, '/settings/ordering');
      await expect(page.getByRole('heading', { name: 'Ordering settings' })).toBeVisible();
      await say(page, 'Ordering rules: how large a discount a sales rep may give by hand, and whether orders stop at a retailer\'s credit limit', 5500);
      await point(page, page.getByLabel('Manual discount cap'));
      await pause(1500);
      await point(page, page.getByText('Check credit limits').first());
      await pause(2000);
    });

    await step('portal', async () => {
      await openPage(E, null, '/settings/portal');
      await expect(page.getByRole('heading', { name: 'Retailer portal settings' })).toBeVisible();
      await say(page, 'Portal visibility: whether shops see their balance, whether they get an SMS when the order leaves the warehouse, and the return window', 5500);
      await point(page, page.getByText('Show balance to retailers').first());
      await pause(1200);
      await point(page, page.getByText('Send SMS on dispatch').first());
      await pause(2200);
    });

    await step('tax', async () => {
      await openPage(E, null, '/settings/tax');
      await expect(page.getByRole('heading', { name: 'Tax rates' }).first()).toBeVisible();
      await say(page, 'Tax: each product points to a tax category, and you choose whether your prices already include tax', 4800);
      await point(page, page.getByText('Prices include tax').first());
      await pause(1200);
      await point(page, page.getByRole('cell', { name: 'Standard' }).first());
      await pause(1500);
    });

    await step('warehouses-routes', async () => {
      await say(page, 'Warehouses are the places where stock is kept', 3500);
      await openPage(E, 'Warehouses', '/master/warehouses');
      await expect(page.getByRole('cell', { name: 'Main warehouse', exact: true })).toBeVisible();
      await pause(2500);
      await say(page, 'Routes group retailers for sales visits and deliveries. Open a route to see its sales reps and its shops', 5000);
      await openPage(E, 'Routes', '/master/routes');
      const route = page.getByRole('link', { name: /Route 1/ }).first();
      await tap(page, route);
      await expect(page.getByText('Retailers on this route').first()).toBeVisible();
      await pause(3500);
    });

    await step('users-roles', async () => {
      await say(page, 'The Users page lists everyone who can sign in to this workspace, with their roles', 4200);
      await openPage(E, null, '/settings/users');
      await expect(page.getByRole('heading', { name: 'Users' }).first()).toBeVisible();
      await pause(3000);
      await say(page, 'Roles are fixed bundles of permissions: sales rep, warehouse staff, delivery staff, accountant and so on', 4500);
      await openPage(E, null, '/settings/roles');
      await expect(page.getByRole('heading', { name: 'Roles and permissions' })).toBeVisible();
      await pause(3000);
      await say(page, 'This table shows exactly what each role may do. For example only the Owner manages the catalogue, only managers approve stock changes', 6000);
      await point(page, page.getByRole('columnheader', { name: 'Warehouse staff' }));
      await page.mouse.wheel(0, 650);
      await pause(3500);
      await page.mouse.wheel(0, -650);
    });

    await step('invite', async () => {
      await say(page, 'Adding a team member: the owner sends an invitation. It goes out by e-mail, or by SMS for people without e-mail', 5200);
      await openPage(E, null, '/settings/users');
      await tap(page, page.getByRole('button', { name: 'Invite user' }));
      const dlg = dialog(page);
      await expect(dlg).toBeVisible();
      await tap(page, dlg.getByRole('radio', { name: /Phone code/ }));
      await pause(1800);
      await say(page, 'We choose e-mail, give the name and the role. A storekeeper gets the Warehouse staff role', 4200);
      await tap(page, dlg.getByRole('radio', { name: /Email and password/ }));
      await typeInto(page, dlg.getByLabel('Name', { exact: true }), sita.name);
      await typeInto(page, dlg.getByLabel('Email', { exact: true }), sita.email);
      await tap(page, dlg.getByRole('checkbox', { name: 'Warehouse staff' }));
      await pause(1200);
      await say(page, 'One click on Send invitation, and the platform e-mails the link', 3500);
      await tap(page, dlg.getByRole('button', { name: 'Send invitation' }));
      await expect(dlg).toBeHidden({ timeout: 30000 });
      await openPage(E, null, '/settings/invitations');
      const myRow = page.getByRole('row').filter({ hasText: sita.email });
      await expect(myRow).toBeVisible();
      await say(page, 'The invitation now waits in the Invitations list. It can be resent or revoked until it is accepted', 4500);
      await point(page, myRow);
      await pause(1500);
    }, { critical: true });

    let link;
    await step('mailpit', async () => {
      await say(page, 'The invitee receives an e-mail. Here is the test mailbox of this environment', 3500);
      await gotoKeepCaption(page, MAILPIT);
      const search = page.getByPlaceholder(/Search/i).first();
      await typeInto(page, search, `to:${sita.email}`);
      await page.keyboard.press('Enter');
      const msg = page.getByText('You are invited to').first();
      await expect(msg).toBeVisible({ timeout: 20000 });
      await say(page, 'There it is: "You are invited to Synthetic synthetic-001", with a personal link that works for 7 days', 5000);
      await tap(page, msg);
      await page.waitForTimeout(1500);
      await pause(2500);
      // read the personal link from the message source
      const list = await (await page.request.get(`${MAILPIT}/api/v1/search?query=${encodeURIComponent('to:' + sita.email)}`)).json();
      const full = await (await page.request.get(`${MAILPIT}/api/v1/message/${list.messages[0].ID}`)).json();
      link = (full.Text.match(/https?:\/\/\S+\/invite#token=[\w-]+/) || [])[0];
      if (!link) throw new Error('no invite link in mail');
    }, { critical: true });

    await step('accept', async () => {
      await say(page, 'Sita clicks the link in the e-mail and lands on the welcome page. It shows her role and how she will sign in', 5000);
      await gotoKeepCaption(page, STAFF + '/__blank');
      await page.evaluate(() => { localStorage.clear(); sessionStorage.removeItem('__nothing'); });
      await E.context.clearCookies();
      await page.goto(link);
      await expect(page.getByRole('heading', { name: /^Join/ })).toBeVisible();
      await pause(3000);
      await say(page, 'She confirms her name and chooses her own password', 3800);
      await typeInto(page, page.getByLabel('Your name'), sita.name);
      await typeInto(page, page.getByLabel('Choose a password'), sita.password);
      await typeInto(page, page.getByLabel('Confirm password'), sita.password);
      await tap(page, page.getByRole('button', { name: 'Accept invitation' }));
      await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible({ timeout: 30000 });
    }, { critical: true });

    await step('limited-menu', async () => {
      await say(page, 'She is in. She sees only what her role allows: stock, catalogue and warehouse tools, but no settings, money or user management', 5500);
      await pause(3500);
      await page.mouse.wheel(0, 300);
      await pause(2500);
      await page.mouse.wheel(0, -300);
      await say(page, 'The new colleague is ready to work. In chapter 4 she receives goods and raises a stock request', 4500);
      await pause(1500);
    });
  },
});

// ============================================================================ chapter 3
const csvGood = (take) => `sku,name,barcode,category_code,base_unit,tax_category
DEMO-IMP${take}-1,Orange Juice 1 L,,JUICE${take},PC,STD
DEMO-IMP${take}-2,Lychee Juice 1 L,,JUICE${take},PC,STD
DEMO-IMP${take}-3,Guava Juice 1 L,,JUICE${take},PC,STD
`;
const csvBad = (take) => `sku,name,barcode,category_code,base_unit,tax_category
DEMO-BAD${take}-1,Apple Juice 1 L,,JUICE${take},PC,STD
DEMO-BAD${take}-2,,,JUICE${take},PC,STD
DEMO-BAD${take}-3,Pineapple Juice 1 L,,SNACKS,PC,STD
DEMO-BAD${take}-4,Tamarind Juice 1 L,,JUICE${take},PC,VAT99
`;

chapters.push({
  n: 3, slug: 'master-data', title: 'Master data',
  subtitle: 'Categories, products and units, prices, discount schemes, retailers and bulk import.',
  async run(E) {
    const { page, say, tap, typeInto, point, pause, expect, step, state, save } = E;
    const take = state.take;
    const P = {
      sku: `DEMO-MJ${take}`, name: 'Mango Juice 1 L', barcode: `890123400${String(take).padStart(4, '0')}`,
      cat: { name: 'Beverages', code: `BEV${take}` }, sub: { name: 'Juices', code: `JUICE${take}` },
    };
    const dbg = process.env.SKIP || process.env.ONLY ? Math.floor(Math.random() * 60) : 0; // debug re-runs need fresh retailer codes
    const R = { code: `RTD${take}${dbg ? 'x' + dbg : ''}`, name: 'Rahman General Store', owner: 'Abdul Rahman', phone: `+88018110003${String(30 + ((take + dbg) % 60)).padStart(2, '0')}` };
    state.product = P; state.retailer = R; save();
    const cell = (text) => page.getByRole('cell', { name: text, exact: true });

    await step('login', async () => {
      await say(page, 'Master data is what the whole business runs on: products, prices, discount schemes and retailers. The owner manages it here', 5200);
      await staffLogin(E);
    }, { critical: true });

    await step('categories', async () => {
      await openPage(E, 'Categories', '/master/categories');
      await expect(page.getByRole('heading', { name: 'Categories' }).first()).toBeVisible();
      await say(page, 'Categories group the products. There are two levels: a main category and sub-categories below it', 4800);
      await tap(page, page.getByRole('button', { name: 'New category' }));
      let dlg = dialog(page);
      await typeInto(page, dlg.getByLabel('Name', { exact: true }), P.cat.name);
      await typeInto(page, dlg.getByLabel('Code', { exact: true }), P.cat.code);
      await tap(page, dlg.getByRole('button', { name: /^(Save|Create)/ }));
      await expect(dlg).toBeHidden({ timeout: 20000 });
      await expect(page.getByRole('row').filter({ hasText: P.cat.code })).toBeVisible();
      await say(page, 'A sub-category is added from the main category\'s menu', 3500);
      await tap(page, page.getByRole('row').filter({ hasText: P.cat.code }).getByRole('button', { name: /^Actions for/ }));
      await tap(page, page.getByRole('menuitem', { name: 'Add subcategory' }));
      dlg = dialog(page);
      await typeInto(page, dlg.getByLabel('Name', { exact: true }), P.sub.name);
      await typeInto(page, dlg.getByLabel('Code', { exact: true }), P.sub.code);
      await pause(800);
      await tap(page, dlg.getByRole('button', { name: /^(Save|Create)/ }));
      await expect(dlg).toBeHidden({ timeout: 20000 });
      await expect(page.getByRole('row').filter({ hasText: P.sub.code }).getByText('Level 2')).toBeVisible();
      await say(page, 'Now "Juices" sits under "Beverages" (Level 2)', 3500);
      await point(page, page.getByRole('row').filter({ hasText: P.sub.code }));
      await pause(1200);
    }, { critical: true });

    await step('product', async () => {
      await openPage(E, 'Products', '/master/products');
      await expect(page.getByRole('heading', { name: 'Products' }).first()).toBeVisible();
      await say(page, 'A new product: SKU, name, category, tax category and the smallest unit it is sold in (the base unit)', 5200);
      await tap(page, page.getByRole('link', { name: 'New product' }).or(page.getByRole('button', { name: 'New product' })));
      await typeInto(page, page.getByLabel('SKU', { exact: true }), P.sku);
      await typeInto(page, page.getByLabel('Name', { exact: true }), P.name);
      await choose(E, page.getByLabel('Category', { exact: true }), new RegExp(P.sub.name));
      await typeInto(page, page.getByLabel('Barcode', { exact: true }), P.barcode);
      await typeInto(page, page.getByLabel('Base unit', { exact: true }), 'PC');
      await choose(E, page.getByLabel('Tax category', { exact: true }), /STD/);
      await tap(page, page.getByRole('button', { name: 'Create product' }));
      await expect(page.getByRole('heading', { name: new RegExp(P.name) }).first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The product exists. Now its units: it is sold by the piece, and also by the case of 24 pieces', 5000);
      await tap(page, page.getByRole('button', { name: 'Add unit' }));
      const dlg = dialog(page);
      await typeInto(page, dlg.getByLabel('Unit name', { exact: true }), 'Case');
      await typeInto(page, dlg.getByLabel(/^Quantity in/), '24');
      await pause(800);
      await tap(page, dlg.getByRole('button', { name: 'Add unit' }));
      await expect(dlg).toBeHidden({ timeout: 20000 });
      await expect(page.getByRole('cell', { name: 'CASE', exact: true })).toBeVisible();
      await say(page, 'Stock is always counted in pieces, and the platform converts cases automatically: 1 case = 24 pieces', 4800);
      await point(page, page.getByRole('row').filter({ hasText: 'CASE' }).first());
      await pause(1200);
    }, { critical: true });

    await step('price-lists', async () => {
      await openPage(E, 'Price lists', '/master/price-lists');
      await expect(page.getByRole('heading', { name: 'Price lists' }).first()).toBeVisible();
      await say(page, 'A price list holds the selling price of each product and unit. This workspace has one list, "Retail", used by default', 5000);
      await tap(page, page.getByRole('link', { name: 'Retail', exact: true }));
      await expect(page.getByText('Edit prices in the table').first()).toBeVisible();
      await say(page, 'We add the price of our new product: 55 per piece and 1,200 per case', 4500);
      await typeInto(page, page.getByLabel('Product', { exact: true }), P.sku);
      await tap(page, page.getByRole('button', { name: new RegExp(P.sku) }));
      const unit = page.getByLabel('Unit', { exact: true });
      await expect(unit.locator('option')).toHaveCount(2);
      await choose(E, unit, /^PC/i);
      await typeInto(page, page.getByLabel('Price', { exact: true }), '55');
      await tap(page, page.getByRole('button', { name: 'Add price' }));
      await expect(page.getByText('1 new price to save')).toBeVisible();
      await expect(page.getByLabel('Product', { exact: true })).toBeVisible();
      await typeInto(page, page.getByLabel('Product', { exact: true }), P.sku);
      await tap(page, page.getByRole('button', { name: new RegExp(P.sku) }));
      await expect(page.getByLabel('Unit', { exact: true }).locator('option')).toHaveCount(2);
      await choose(E, page.getByLabel('Unit', { exact: true }), 'CASE');
      await typeInto(page, page.getByLabel('Price', { exact: true }), '1200');
      await tap(page, page.getByRole('button', { name: 'Add price' }));
      await expect(page.getByText('2 new prices to save')).toBeVisible();
      await tap(page, page.getByRole('button', { name: 'Save prices' }));
      await expect(page.getByText('No unsaved changes.').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'Prices are saved. Changing a price later is just as simple: edit the number in the table and save', 4800);
      await typeInto(page, page.getByRole('searchbox', { name: /Search products in this list/ }), P.sku);
      const piece = page.getByRole('row').filter({ hasText: P.sku }).getByLabel(/^Price of .* \(PC\)/);
      await expect(piece).toBeVisible({ timeout: 20000 });
      await typeInto(page, piece, '58');
      await tap(page, page.getByRole('button', { name: 'Save prices' }));
      await expect(page.getByText('No unsaved changes.').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The piece price is now 58. Bigger customers can get their own list: we create a "Wholesale" list', 5000);
      await openPage(E, 'Price lists', '/master/price-lists');
      await tap(page, page.getByRole('button', { name: 'New price list' }));
      const sheet = dialog(page);
      await typeInto(page, sheet.getByLabel('Code', { exact: true }), `WSALE${take}`);
      await typeInto(page, sheet.getByLabel('Name', { exact: true }), 'Wholesale');
      await tap(page, sheet.getByRole('button', { name: 'Create price list' }));
      await expect(page.getByText('Edit prices in the table').first()).toBeVisible({ timeout: 20000 });
      await typeInto(page, page.getByLabel('Product', { exact: true }), P.sku);
      await tap(page, page.getByRole('button', { name: new RegExp(P.sku) }));
      await expect(page.getByLabel('Unit', { exact: true }).locator('option')).toHaveCount(2);
      await choose(E, page.getByLabel('Unit', { exact: true }), 'CASE');
      await typeInto(page, page.getByLabel('Price', { exact: true }), '1100');
      await tap(page, page.getByRole('button', { name: 'Add price' }));
      await tap(page, page.getByRole('button', { name: 'Save prices' }));
      await expect(page.getByText('No unsaved changes.').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'In the Wholesale list a case costs 1,100 instead of 1,200. Which list a shop uses is set on the shop itself', 5000);
      await pause(1500);
    }, { critical: true });

    await step('discount', async () => {
      await openPage(E, 'Discount rules', '/master/discount-rules');
      await expect(page.getByRole('heading', { name: 'Discount rules' }).first()).toBeVisible();
      await say(page, 'Discount rules apply automatically at order time: a percentage, an amount off per unit, or "buy some, get some free"', 5500);
      await tap(page, page.getByRole('link', { name: 'New discount rule' }).or(page.getByRole('button', { name: 'New discount rule' })));
      await typeInto(page, page.getByLabel('Name', { exact: true }), 'Mango Juice: 10% off from 5 cases');
      await point(page, page.getByLabel('Type', { exact: true }));
      await typeInto(page, page.getByLabel('Product', { exact: true }), P.sku);
      await tap(page, page.getByRole('button', { name: new RegExp(P.sku) }));
      await typeInto(page, page.getByLabel('Percentage', { exact: true }), '10');
      await say(page, 'This scheme gives 10% off Mango Juice when a retailer orders at least 120 pieces, which is 5 cases', 5200);
      await typeInto(page, page.getByLabel('Minimum quantity', { exact: true }), '120');
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Create rule' }));
      await expect(page.getByText('Mango Juice: 10% off from 5 cases').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The scheme is saved and active. A "buy 5 get 1 free" scheme is created the same way', 4200);
      await pause(1500);
    }, { critical: true });

    await step('retailer', async () => {
      await openPage(E, 'Retailers', '/master/retailers');
      await expect(page.getByRole('heading', { name: 'Retailers' }).first()).toBeVisible();
      await say(page, 'Now a new customer: the retailer, with its code, owner, phone and the sales route that visits it', 5000);
      await tap(page, page.getByRole('link', { name: 'New retailer' }).or(page.getByRole('button', { name: 'New retailer' })));
      await typeInto(page, page.getByLabel('Code', { exact: true }), R.code);
      await typeInto(page, page.getByLabel('Shop name', { exact: true }), R.name);
      await typeInto(page, page.getByLabel('Owner name', { exact: true }), R.owner);
      await typeInto(page, page.getByLabel('Phone', { exact: true }), R.phone);
      await choose(E, page.getByLabel('Route', { exact: true }), 'Route 1');
      await typeInto(page, page.getByLabel('Address line 1', { exact: true }), 'Market Road');
      await typeInto(page, page.getByLabel('City', { exact: true }), 'Dhaka');
      await tap(page, page.getByRole('button', { name: 'Create retailer' }));
      await expect(page.getByText('Credit and pricing').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'Credit limit and price list are set on the retailer: here at most 50,000 on credit, and the Wholesale price list', 5500);
      await tap(page, page.getByRole('checkbox', { name: /No credit limit/ }));
      await typeInto(page, page.getByLabel('Credit limit', { exact: true }), '50000');
      await choose(E, page.getByLabel('Price list', { exact: true }), /Wholesale/);
      await tap(page, page.getByRole('button', { name: 'Save credit and pricing' }));
      await expect(page.getByText(/saved/i).first()).toBeVisible({ timeout: 20000 });
      await pause(1500);
    }, { critical: true });

    await step('block', async () => {
      await say(page, 'If a shop stops paying, the owner can block it: new orders are stopped, past orders and balances stay', 5000);
      await page.evaluate(() => window.scrollTo(0, 0));
      await tap(page, page.getByRole('button', { name: 'Block', exact: true }));
      const dlg = dialog(page);
      await expect(dlg).toBeVisible();
      await pause(1500);
      await tap(page, dlg.getByRole('button', { name: 'Block', exact: true }));
      await expect(page.getByText('This retailer is blocked and cannot place new orders.')).toBeVisible({ timeout: 20000 });
      await say(page, 'The shop now shows as blocked. One click unblocks it again when the account is settled', 4500);
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Unblock', exact: true }));
      await expect(page.getByText('This retailer is blocked and cannot place new orders.')).toBeHidden({ timeout: 20000 });
      await pause(1500);
    });

    await step('import', async () => {
      await openPage(E, 'Import data', '/master/imports');
      await expect(page.getByRole('heading', { name: 'Import data' }).first()).toBeVisible();
      await say(page, 'Many records at once? Import them from a spreadsheet file (CSV). Choose what to import, then download the template', 5500);
      await choose(E, page.getByLabel('What to import', { exact: true }), 'Products');
      const dl = page.waitForEvent('download');
      await tap(page, page.getByRole('button', { name: 'Download template' }));
      const download = await dl;
      const tplPath = path.join(FILES, 'products-template.csv');
      await download.saveAs(tplPath);
      await pause(800);
      await showCsv(E, 'The downloaded template: one row per product', fs.readFileSync(tplPath, 'utf8'), 5000);
      const good = path.join(FILES, `products-ok-${take}.csv`);
      fs.writeFileSync(good, csvGood(take));
      await say(page, 'We fill it in: three more juices to add. This file is correct', 4200);
      await showCsv(E, 'Our file: three new products', csvGood(take), 6000);
      await page.setInputFiles('input[type=file]', good);
      await pause(800);
      await tap(page, page.getByRole('button', { name: 'Upload and check' }));
      await expect(page.getByText(/rows? (was|were) imported|The import is complete/).first()).toBeVisible({ timeout: 60000 });
      await say(page, 'The file is checked and imported: three products created in one go', 4500);
      await pause(2500);
    }, { critical: false });

    await step('import-bad', async () => {
      await say(page, 'What if the file has mistakes? Here is a deliberately wrong file: a missing name, an unknown category and an unknown tax category', 6000);
      await openPage(E, 'Import data', '/master/imports');
      await expect(page.getByRole('heading', { name: 'Import data' }).first()).toBeVisible();
      await showCsv(E, 'A file with three mistakes', csvBad(take), 6500);
      const bad = path.join(FILES, `products-wrong-${take}.csv`);
      fs.writeFileSync(bad, csvBad(take));
      await choose(E, page.getByLabel('What to import', { exact: true }), 'Products');
      await page.setInputFiles('input[type=file]', bad);
      await pause(800);
      await tap(page, page.getByRole('button', { name: 'Upload and check' }));
      await expect(page.getByText('Nothing was imported').first()).toBeVisible({ timeout: 60000 });
      await say(page, 'Nothing is imported: it is all or nothing. The error report says exactly which row, which column and what is wrong', 6000);
      await expect(page.getByRole('heading', { name: 'Error report' })).toBeVisible();
      await point(page, page.getByRole('heading', { name: 'Error report' }));
      await page.mouse.wheel(0, 300);
      await pause(4500);
      await say(page, 'Fix those rows, upload the whole file again, and it goes through. No half-finished data is ever left behind', 5200);
      await pause(1500);
    });
  },
});

// ============================================================================ chapter 4
chapters.push({
  n: 4, slug: 'stock-warehouse', title: 'Stock and warehouse',
  subtitle: 'Balances, receiving goods, the ledger, approvals for corrections and cycle counts.',
  async run(E) {
    const { page, say, tap, typeInto, point, pause, expect, step, state, save } = E;
    const P = state.product;
    const sita = state.sita;
    if (!P || !sita) throw new Error('chapters 2 and 3 must be recorded first (c-setup-state.json)');
    const row = (text) => page.getByRole('row').filter({ hasText: text });
    const pickProduct = async (scope, label) => {
      await typeInto(page, scope.getByLabel(label, { exact: true }), P.sku);
      await tap(page, scope.getByRole('button', { name: new RegExp(P.sku) }));
    };

    await step('login', async () => {
      await say(page, 'Back to Sita, the storekeeper invited earlier. She signs in with her own e-mail and password', 4500);
      await staffLogin(E, { email: sita.email, password: sita.password });
    }, { critical: true });

    await step('overview', async () => {
      await openPage(E, 'Stock', '/stock');
      await expect(page.getByRole('heading', { name: 'Stock' }).first()).toBeVisible();
      await expect(page.getByRole('row').nth(1)).toBeVisible();
      await say(page, 'The Stock page shows every product in every warehouse: what is on hand, what is reserved for orders, and what is still available to sell', 6500);
      await point(page, page.getByRole('columnheader', { name: 'On hand' }));
      await point(page, page.getByRole('columnheader', { name: 'Reserved' }));
      await point(page, page.getByRole('columnheader', { name: 'Available' }));
      await pause(2000);
    });

    await step('receipt', async () => {
      await say(page, 'A delivery arrives from the supplier: 20 cases of our new Mango Juice. Sita records it with "Receive goods"', 5200);
      await openPage(E, 'Receive goods', '/stock/receipts/new');
      await expect(page.getByRole('heading', { name: 'Receive goods' }).first()).toBeVisible();
      const wh = page.getByLabel('Warehouse', { exact: true });
      await expect(wh.locator('option')).not.toHaveCount(0);
      await choose(E, wh, /Main warehouse/);
      await typeInto(page, page.getByLabel('Supplier reference'), `DN-${state.take}0417`);
      await pickProduct(page, 'Add a product');
      await expect(page.getByLabel('Quantity (line 1)')).toBeVisible();
      await choose(E, page.getByLabel('Unit (line 1)'), /CASE/);
      await typeInto(page, page.getByLabel('Quantity (line 1)'), '20');
      await expect(page.getByText('= 480 PC')).toBeVisible();
      await say(page, 'She enters 20 cases. The platform shows the same quantity in pieces: 480', 4200);
      await pause(1500);
      await tap(page, page.getByRole('button', { name: 'Post receipt' }));
      await expect(page.getByText('Receipt posted').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'Posted. The stock went up immediately', 3200);
      await pause(1200);
    }, { critical: true });

    await step('ledger', async () => {
      await tap(page, page.getByRole('link', { name: 'View in ledger' }));
      await expect(page.getByText('Goods received').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The stock ledger records every movement: what, when, how many, and who did it. Entries are never edited or deleted', 5800);
      await point(page, row('Goods received').first());
      await pause(2500);
      await openPage(E, 'Stock', '/stock');
      await typeInto(page, page.getByRole('searchbox', { name: /Search by name or SKU/ }), P.sku);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('row')).toHaveCount(2, { timeout: 20000 });
      await expect(row(P.sku)).toBeVisible({ timeout: 20000 });
      await say(page, 'Back on the Stock page: 480 pieces on hand, 480 available, none reserved yet', 4500);
      await point(page, row(P.sku));
      await pause(1500);
    });

    await step('adjustment-request', async () => {
      await say(page, 'While unloading, 6 bottles broke. Corrections to stock need a second person\'s approval. Sita requests an adjustment', 6000);
      await openPage(E, 'Adjustments', '/stock/adjustments');
      await expect(page.getByRole('heading', { name: 'Stock adjustments' }).first()).toBeVisible();
      await tap(page, page.getByRole('button', { name: 'Request adjustment' }).first());
      const dlg = dialog(page);
      await expect(dlg).toBeVisible();
      await choose(E, dlg.getByLabel('Warehouse', { exact: true }), /Main warehouse/);
      await pickProduct(dlg, 'Product');
      await choose(E, dlg.getByLabel('What happened', { exact: true }), 'Remove stock');
      await choose(E, dlg.getByLabel('Unit', { exact: true }), /^PC$/);
      await typeInto(page, dlg.getByLabel('Quantity', { exact: true }), '6');
      await choose(E, dlg.getByLabel('Reason', { exact: true }), 'Damaged');
      await typeInto(page, dlg.getByLabel('Note', { exact: true }), '6 bottles broken while unloading the truck');
      await pause(800);
      await tap(page, dlg.getByRole('button', { name: 'Send request' }));
      await expect(dlg).toBeHidden({ timeout: 20000 });
      await expect(row('Waiting for approval').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The request is waiting for approval. Until someone approves it, the stock does not change', 4800);
      await point(page, row('Waiting for approval').first());
      await pause(1500);
    }, { critical: true });

    await step('count', async () => {
      await say(page, 'Cycle count: Sita counts the shelf and enters what she sees. The system quantity stays hidden so it cannot influence her', 6000);
      await openPage(E, 'Cycle counts', '/stock/counts');
      await expect(page.getByRole('heading', { name: 'Cycle counts' }).first()).toBeVisible();
      await tap(page, page.getByRole('button', { name: 'Start a count' }).first());
      const dlg = dialog(page);
      await choose(E, dlg.getByLabel('Warehouse', { exact: true }), /Main warehouse/);
      await typeInto(page, dlg.getByLabel('Note'), 'Aisle 3, juices');
      await tap(page, dlg.getByRole('button', { name: 'Start a count' }));
      await expect(page.getByText('Count what you see')).toBeVisible({ timeout: 20000 });
      await pickProduct(page, 'Add a product');
      await expect(page.getByLabel(/^Counted quantity:/)).toBeVisible();
      await choose(E, page.getByLabel(/^Unit:/), /^PC$/);
      await typeInto(page, page.getByLabel(/^Counted quantity:/), '476');
      await say(page, 'She counted 476 pieces of Mango Juice on the shelf and submits the count', 4200);
      await tap(page, page.getByRole('button', { name: 'Submit count' }));
      const confirm = dialog(page);
      await expect(confirm).toBeVisible();
      await pause(1500);
      await tap(page, confirm.getByRole('button', { name: 'Submit count' }));
      await expect(page.getByText('Count results')).toBeVisible({ timeout: 20000 });
      await say(page, 'The system expected 480, she counted 476. The difference of 4 automatically becomes another adjustment request', 5800);
      await point(page, page.getByRole('row').filter({ hasText: P.sku }));
      await pause(2000);
    }, { critical: true });

    await step('switch-user', async () => {
      await say(page, 'Sita cannot approve her own requests. The owner will decide, so Sita signs out', 4200);
      await staffLogout(E);
      await say(page, 'The owner signs in', 2500);
      await staffLogin(E, OWNER);
    }, { critical: true });

    await step('approve', async () => {
      await say(page, 'The owner opens Stock, then Adjustments, to see what is waiting for a decision', 4200);
      await openPage(E, 'Adjustments', '/stock/adjustments');
      await expect(row('Waiting for approval').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'Two requests from Sita: the damaged bottles and the count difference, each with its reason and note', 5500);
      await point(page, row(P.sku).first());
      await pause(2000);
      for (let i = 0; i < 2; i++) {
        const pending = row('Waiting for approval').filter({ hasText: P.name }).first();
        await expect(pending).toBeVisible();
        await tap(page, pending.getByRole('button', { name: /^Actions/ }));
        await tap(page, page.getByRole('menuitem', { name: 'Approve' }));
        const dlg = dialog(page);
        await expect(dlg).toBeVisible();
        if (i === 0) await say(page, 'Approving writes the change to the ledger at once, and the stock is corrected', 4500);
        await pause(1200);
        await tap(page, dlg.getByRole('button', { name: 'Approve' }));
        await expect(dlg).toBeHidden({ timeout: 20000 });
        await pause(1200);
      }
      await expect(row('Approved').first()).toBeVisible();
      await say(page, 'Both are approved', 2500);
      await pause(1500);
    }, { critical: true });

    await step('after', async () => {
      await openPage(E, 'Stock ledger', '/stock/movements');
      await pickProduct(page, 'Product');
      await expect(row('Adjustment (removed)').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'The ledger now shows the two adjustments next to the receipt: 480 in, then 6 and 4 out', 5000);
      await point(page, row('Adjustment (removed)').first());
      await pause(2000);
      await openPage(E, 'Stock', '/stock');
      await typeInto(page, page.getByRole('searchbox', { name: /Search by name or SKU/ }), P.sku);
      await page.keyboard.press('Enter');
      await expect(page.getByRole('row')).toHaveCount(2, { timeout: 20000 });
      await expect(row(P.sku).getByText('470').first()).toBeVisible({ timeout: 20000 });
      await say(page, 'Stock on hand is now 470 pieces, and every step can be traced back to a person and a reason', 5000);
      await point(page, row(P.sku));
      await pause(1500);
    });

    await step('opening', async () => {
      await openPage(E, 'Opening stock', '/stock/opening-import');
      await expect(page.getByRole('heading', { name: 'Opening stock' }).first()).toBeVisible();
      await say(page, 'When a new distributor starts, the stock already on the shelves is loaded once from a CSV file: the opening stock import', 6000);
      await pause(3500);
    });
  },
});
