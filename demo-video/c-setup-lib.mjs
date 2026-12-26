// Shared helpers for the "version C" setup chapters (2, 3, 4). Extends lib.mjs without modifying it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export * from './lib.mjs';
import { say as baseSay, tap, typeInto, point, pause } from './lib.mjs';

let lastCaption = '';
export async function say(page, text, ms) { lastCaption = text; return baseSay(page, text, ms); }

/** Navigate to another origin (e.g. Mailpit) and show the current caption again at once. */
export async function gotoKeepCaption(page, url) {
  await page.goto(url);
  if (lastCaption) {
    await page.evaluate((t) => {
      sessionStorage.setItem('__cap', t);
      const el = document.getElementById('__cap');
      if (el) { el.textContent = t; el.style.display = 'flex'; }
    }, lastCaption);
  }
}

const here = path.dirname(fileURLToPath(import.meta.url));
export const OUTC = path.join(here, 'version-c');
export const STATE_FILE = path.join(OUTC, 'c-setup-state.json');
export const FILES = path.join(OUTC, 'files-setup');

export const STAFF = 'http://synthetic-001.app.localhost:5173';
export const OWNER = { email: 'owner@synthetic-001.local', password: 'synthetic-owner-password' };

export function loadState() {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
}
export function saveState(s) {
  fs.mkdirSync(OUTC, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

export async function staffLogin(E, who = OWNER, welcome = /Welcome/) {
  const { page, expect } = E;
  await page.goto(STAFF + '/login');
  await typeInto(page, page.getByRole('textbox', { name: 'Email' }), who.email);
  await typeInto(page, page.getByLabel('Password', { exact: true }), who.password);
  for (let attempt = 0; attempt < 6; attempt++) {
    await tap(page, page.getByRole('button', { name: 'Sign in', exact: true }));
    const ok = page.getByRole('heading', { name: welcome });
    const limited = page.getByText(/Too many tries/);
    await ok.or(limited).first().waitFor({ timeout: 30000 });
    if (await ok.isVisible()) return;
    const secs = Number((await limited.first().innerText()).match(/(\d+)\s*sec/)?.[1] ?? 15);
    console.log('login rate limited, waiting', secs);
    await new Promise((r) => setTimeout(r, (secs + 2) * 1000));
  }
  await expect(page.getByRole('heading', { name: welcome })).toBeVisible({ timeout: 30000 });
}

/** Sign out through the account menu (real UI). */
export async function staffLogout(E) {
  const { page } = E;
  await page.evaluate(() => window.scrollTo(0, 0));
  await tap(page, page.locator('header').getByRole('button').last());
  await tap(page, page.getByRole('menuitem', { name: /Sign out/ }));
  await page.getByRole('button', { name: 'Sign in', exact: true }).waitFor({ timeout: 20000 });
}

/** Go to an app page: click the sidebar item when it is on screen, otherwise navigate directly. */
export async function openPage(E, label, p) {
  const { page } = E;
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  if (label) {
    const link = page.getByRole('navigation').getByRole('link', { name: label, exact: true }).first();
    const box = await link.boundingBox().catch(() => null);
    if (box && box.y + box.height < 700) {
      await tap(page, link);
      await page.waitForURL((u) => u.pathname === p || u.pathname.startsWith(p), { timeout: 15000 }).catch(() => {});
      return;
    }
  }
  await page.goto(STAFF + p);
}

/** Pick an option of a native select, pointing at it first so viewers can follow. */
export async function choose(E, locator, label) {
  await point(E.page, locator);
  if (typeof label === 'number') await locator.selectOption({ index: label });
  else if (label instanceof RegExp) {
    const opts = await locator.locator('option').allTextContents();
    const hit = opts.find((o) => label.test(o));
    if (!hit) throw new Error('no option ' + label + ' in ' + opts.join('|'));
    await locator.selectOption({ label: hit });
  } else await locator.selectOption({ label });
}

/** Overlay card with an HTML snippet, e.g. the content of a CSV file. */
export async function showCsv(E, heading, csvText, ms = 6500) {
  const rows = csvText.trim().split('\n').map((l) => l.split(','));
  const table = `<table style="border-collapse:collapse;font:22px/1.5 monospace;background:#fff;color:#111;border-radius:8px;overflow:hidden">`
    + rows.map((r, i) => `<tr>${r.map((c) => `<td style="border:1px solid #cbd5e1;padding:6px 14px;${i === 0 ? 'background:#dbeafe;font-weight:700' : ''}">${c}</td>`).join('')}</tr>`).join('')
    + `</table>`;
  await E.card(E.page, heading, table, ms);
  await E.hideCard(E.page);
}

export const dialog = (page) => page.getByRole('dialog').or(page.getByRole('alertdialog'));
export { tap, typeInto, point, pause };
