// Helpers for the "version C / flow 2" recording (chapters 8-12): API client for set-up and checks,
// user definitions, state file. Re-uses the caption / cursor / phone-frame helpers of ../lib.mjs unchanged.
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export * from './lib.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
export const VC = path.join(here, 'version-c');
export const STATE_FILE = path.join(VC, 'state-flow2.json');

export const URLS = {
  STAFF: 'http://synthetic-001.app.localhost:5173',
  PORTAL: 'http://synthetic-001.shop.localhost:5174',
  MAILPIT: 'http://localhost:8025',
};
export const API = URLS.STAFF + '/api/v1';
export const PORTAL_API = URLS.PORTAL + '/api/v1';

export const PASSWORD = 'flow2-password-123';
export const USERS = {
  owner: { email: 'owner@synthetic-001.local', password: 'synthetic-owner-password', name: 'Synthetic Owner' },
  accountant: { email: 'flow2-accountant@synthetic-001.local', password: PASSWORD, name: 'Anika Accountant', roles: ['ACCOUNTANT'] },
  warehouse: { email: 'flow2-warehouse@synthetic-001.local', password: PASSWORD, name: 'Wasim Warehouse', roles: ['WAREHOUSE_MANAGER'] },
  driver: { phone: '+8801811000201', name: 'Dilip Driver', roles: ['DELIVERY_STAFF'] },
};
// Retailers of this flow (RT006..RT010). R1 = RT006, RT008, RT010; R2 = RT007, RT009.
export const RETAILER_CODES = ['RT006', 'RT007', 'RT008', 'RT009', 'RT010'];
export const PORTAL_PHONES = { RT006: '+8801811000211', RT007: '+8801811000212', RT008: '+8801811000213' };

export function loadState() {
  return fs.existsSync(STATE_FILE) ? JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) : {};
}
export function saveState(s) {
  fs.mkdirSync(VC, { recursive: true });
  fs.writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));
}

const uuid = () => crypto.randomUUID();
const TOKEN_FILE = path.join(VC, '.tokens-flow2.json');
const readTokens = () => (fs.existsSync(TOKEN_FILE) ? JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')) : {});
const tokens = readTokens();
const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// The platform allows 30 logins per IP per 15 minutes and three recorders share this laptop: reuse tokens (10 min life).
export async function loginStaff(who) {
  const u = USERS[who];
  for (let attempt = 0; attempt < 40; attempt++) {
    const r = await fetch(API + '/auth/login', {
      method: 'POST',
      headers: { Origin: URLS.STAFF, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: u.email, password: u.password }),
    });
    if (r.status === 429) { console.log('login rate limited, waiting 30 s'); await sleepMs(30000); continue; }
    if (!r.ok) throw new Error(`login ${who}: ${r.status} ${await r.text()}`);
    const j = await r.json();
    tokens[who] = { token: j.accessToken, at: Date.now() };
    fs.mkdirSync(VC, { recursive: true });
    fs.writeFileSync(TOKEN_FILE, JSON.stringify(tokens));
    return j.accessToken;
  }
  throw new Error('login rate limited too long');
}

/** JSON API call as one of the staff users. Returns {status, body, etag}. Re-logs in when the token is old. */
export async function api(who, method, p, body, extraHeaders = {}) {
  if (!tokens[who] || Date.now() - tokens[who].at > 8 * 60 * 1000) await loginStaff(who);
  const headers = {
    Origin: URLS.STAFF,
    Authorization: 'Bearer ' + tokens[who].token,
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (method !== 'GET') headers['Idempotency-Key'] = headers['Idempotency-Key'] ?? uuid();
  let r = await fetch(API + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  if (r.status === 401) {
    await loginStaff(who);
    headers.Authorization = 'Bearer ' + tokens[who].token;
    r = await fetch(API + p, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  }
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: r.status, body: json, etag: r.headers.get('etag') };
}
export async function must(who, method, p, body, extra) {
  const r = await api(who, method, p, body, extra);
  if (r.status >= 300) throw new Error(`${method} ${p} -> ${r.status} ${JSON.stringify(r.body).slice(0, 400)}`);
  return r;
}

/** Collect every page of a list endpoint. */
export async function listAll(who, p) {
  const out = [];
  let cursor = null;
  do {
    const sep = p.includes('?') ? '&' : '?';
    const r = await must(who, 'GET', `${p}${sep}limit=100${cursor ? '&cursor=' + encodeURIComponent(cursor) : ''}`);
    out.push(...(r.body.items ?? []));
    cursor = r.body.nextCursor;
  } while (cursor);
  return out;
}

export const money = (minor) => ({ amountMinor: minor, currency: 'BDT' });

/** Staff login in the browser (e-mail + password), like version A. */
export async function staffLoginUi(E, who) {
  const { page, typeInto, tap, expect } = E;
  const u = USERS[who];
  await page.goto(URLS.STAFF + '/login');
  await typeInto(page, page.getByRole('textbox', { name: 'Email' }), u.email);
  await typeInto(page, page.getByLabel('Password', { exact: true }), u.password);
  await tap(page, page.getByRole('button', { name: 'Sign in', exact: true }));
  await expect(page.getByRole('heading', { name: /Welcome/ })).toBeVisible();
}

export const sh = (cmd) => execSync(cmd, { maxBuffer: 1 << 24 }).toString();

/** All SMS the sink received (key order in the sink log varies, so parse each json block). */
export function smsMessages() {
  const log = sh('docker logs --tail 2000 distributor-sms-sink-1 2>&1');
  const out = [];
  const re = /"json": \{([^}]*)\}/g;
  let m;
  while ((m = re.exec(log))) {
    const to = /"to":\s*"([^"]+)"/.exec(m[1])?.[1];
    const text = /"text":\s*"((?:[^"\\]|\\.)*)"/.exec(m[1])?.[1];
    if (to && text) out.push({ to, text });
  }
  return out;
}
export function smsCode(phone, notBefore = []) {
  for (let i = 0; i < 40; i++) {
    const hit = smsMessages().filter((x) => x.to === phone).map((x) => /code is (\d{6})/.exec(x.text)?.[1]).filter(Boolean);
    const last = hit.at(-1);
    if (last && !notBefore.includes(last)) return last;
    sh('sleep 0.5');
  }
  throw new Error('no SMS code for ' + phone);
}

// ---------------------------------------------------------------- settings (dispatch SMS only)
export async function setDispatchSms(on) {
  const g = await must('owner', 'GET', '/tenant-settings');
  if (g.body.smsOnDispatch === on) return g.body.smsOnDispatch;
  const r = await must('owner', 'PATCH', '/tenant-settings', { smsOnDispatch: on }, { 'If-Match': g.etag });
  return r.body.smsOnDispatch;
}

/** Serve a small viewer page for the SMS the test SMS gateway (local sink) received. Real data, read from its log. */
export async function installSmsLogRoute(context) {
  await context.route('**/__smslog**', async (route) => {
    const url = new URL(route.request().url());
    const needles = (url.searchParams.get('match') ?? '').split(',').filter(Boolean);
    const msgs = smsMessages().filter((m) => !needles.length || needles.some((n) => m.text.includes(n))).slice(-4);
    const esc = (s) => s.replace(/\\"/g, '"').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const rows = msgs.map((m) => `<div class="m"><div class="to">To ${esc(m.to)}</div><div class="tx">${esc(m.text)}</div></div>`).join('')
      || '<div class="m"><div class="tx">No message yet.</div></div>';
    await route.fulfill({
      status: 200, contentType: 'text/html',
      body: `<!doctype html><html><head><meta charset="utf-8"><title>SMS gateway log</title><style>
      body{margin:0;background:#0f172a;color:#e2e8f0;font-family:"Segoe UI",Roboto,Arial,sans-serif;padding:40px 60px}
      h1{font-size:30px;margin:0 0 6px}p{margin:0 0 24px;color:#94a3b8;font-size:18px}
      .m{background:#1e293b;border-left:6px solid #22c55e;border-radius:10px;padding:14px 20px;margin-bottom:14px}
      .to{font-size:16px;color:#7dd3fc;margin-bottom:6px}.tx{font-size:22px;line-height:1.35}</style></head><body>
      <h1>SMS gateway log</h1><p>Messages the platform handed to the SMS gateway (the test gateway on this laptop - no real phone is called).</p>${rows}</body></html>`,
    });
  });
}

import { point as _point } from './lib.mjs';
/** Like typeInto but never presses Ctrl+A (inside a phone dialog that could select the whole page text on screen). */
export async function typeSafe(page, locator, text) {
  const loc = locator.first();
  await _point(page, loc);
  await loc.click();
  await loc.fill('');
  await loc.pressSequentially(text, { delay: 70 });
}
