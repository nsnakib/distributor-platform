// Idempotent set-up for chapters 8-12 (uses the API; scenes themselves are shown in the real UI by the recorder).
//   node c-flow2-setup.mjs users | orders8 | ...
import { api, must, listAll, loadState, saveState, USERS, URLS, API, PASSWORD, sh, smsMessages } from './c-flow2-lib.mjs';

const TOKEN_RE = /invite#token=([A-Za-z0-9_-]{20,})/;

async function tokenFromMail(email) {
  for (let i = 0; i < 20; i++) {
    const r = await fetch(URLS.MAILPIT + '/api/v1/search?query=' + encodeURIComponent('to:' + email));
    const j = await r.json();
    const id = j.messages?.[0]?.ID;
    if (id) {
      const m = await (await fetch(URLS.MAILPIT + '/api/v1/message/' + id)).json();
      const mm = TOKEN_RE.exec(m.Text);
      if (mm) return mm[1];
    }
    await new Promise((r2) => setTimeout(r2, 500));
  }
  throw new Error('no invitation mail for ' + email);
}
function tokenFromSms(phone) {
  const hit = smsMessages().filter((x) => x.to === phone).map((x) => /invite#token=([A-Za-z0-9_-]{20,})/.exec(x.text)?.[1]).filter(Boolean);
  if (!hit.length) throw new Error('no invitation SMS for ' + phone);
  return hit.at(-1);
}

export async function ensureUsers() {
  const users = await listAll('owner', '/users');
  const byEmail = new Map(users.map((u) => [u.email, u]));
  for (const key of ['accountant', 'warehouse', 'driver']) {
    const u = USERS[key];
    const existing = u.email ? byEmail.get(u.email) : users.find((x) => x.phone === u.phone || x.displayName === u.name);
    if (existing) { console.log('user exists', key, existing.status); continue; }
    const body = u.email
      ? { loginMethod: 'EMAIL_PASSWORD', email: u.email, name: u.name, roles: u.roles }
      : { loginMethod: 'PHONE_OTP', phone: u.phone, name: u.name, roles: u.roles };
    const created = await api('owner', 'POST', '/invitations', body);
    if (created.status === 409) {
      // an invitation is already pending: re-send it (new token)
      const inv = (await listAll('owner', '/invitations?status=PENDING')).find((i) => (u.email ? i.email === u.email : i.phone === u.phone));
      if (!inv) throw new Error('conflict but no pending invitation for ' + key);
      await must('owner', 'POST', `/invitations/${inv.id}/resend`);
    } else if (created.status >= 300) throw new Error('invite ' + key + ' ' + JSON.stringify(created.body));
    const token = u.email ? await tokenFromMail(u.email) : tokenFromSms(u.phone);
    const r = await fetch(API + '/auth/invitations/accept', {
      method: 'POST', headers: { Origin: URLS.STAFF, 'Content-Type': 'application/json' },
      body: JSON.stringify(u.email ? { token, name: u.name, password: u.password } : { token, name: u.name }),
    });
    console.log('accepted', key, r.status);
  }
  const all = await listAll('owner', '/users');
  const st = loadState();
  st.users = Object.fromEntries(all.map((u) => [u.displayName, u.id]));
  saveState(st);
  return all;
}

if (process.argv[1].endsWith('c-flow2-setup.mjs')) {
  const cmd = process.argv[2] ?? 'users';
  if (cmd === 'users') console.log((await ensureUsers()).map((u) => [u.displayName, u.email, u.phone, u.status, u.roles.join('+')].join(' | ')).join('\n'));
}

// ---------------------------------------------------------------- orders for chapter 8
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const sample = async () => {
  const retailers = await listAll('owner', '/retailers');
  const products = await listAll('owner', '/products');
  const units = {};
  for (const p of products) units[p.sku] = (await must('owner', 'GET', `/products/${p.id}/units`)).body.items;
  return { retailers: Object.fromEntries(retailers.map((r) => [r.code, r])), products: Object.fromEntries(products.map((p) => [p.sku, p])), units };
};

/** One staff order -> accepted -> picked in full -> PACKED. lines: [[sku, 'CASE'|'PC', qty], ...] */
export async function packedOrder(S, code, lines, { note } = {}) {
  const body = {
    retailerId: S.retailers[code].id,
    submit: true,
    ...(note ? { note } : {}),
    lines: lines.map(([sku, unit, quantity]) => ({
      productId: S.products[sku].id,
      unitId: S.units[sku].find((u) => u.unitName === unit).id,
      quantity,
    })),
  };
  const o = (await must('owner', 'POST', '/orders', body)).body;
  let order = o;
  if (order.status !== 'ACCEPTED') {
    const g = (await must('owner', 'GET', '/orders/' + o.id));
    order = g.body;
    if (order.status === 'ON_HOLD' || order.status === 'SUBMITTED' || order.status === 'PENDING_APPROVAL') {
      await must('owner', 'POST', `/orders/${o.id}/approve`, {});
      order = (await must('owner', 'GET', '/orders/' + o.id)).body;
    }
  }
  // find the pick task
  let task = null;
  for (let i = 0; i < 20 && !task; i++) {
    const tasks = await listAll('warehouse', '/pick-tasks?status=PENDING,IN_PROGRESS');
    task = tasks.find((t) => t.orderId === o.id);
    if (!task) await new Promise((r) => setTimeout(r, 400));
  }
  if (!task) throw new Error('no pick task for ' + order.orderNo + ' status ' + order.status);
  await must('warehouse', 'POST', `/pick-tasks/${task.id}/start`, undefined);
  const full = (await must('warehouse', 'GET', '/pick-tasks/' + task.id)).body;
  for (const l of full.lines) await must('warehouse', 'POST', `/pick-tasks/${task.id}/lines/${l.id}/pick`, { quantityPickedBase: l.quantityToPickBase });
  await must('warehouse', 'POST', `/pick-tasks/${task.id}/complete`, undefined);
  return { id: o.id, orderNo: order.orderNo, code };
}

export async function ordersForChapter8() {
  const S = await sample();
  const k = rnd(1, 9);
  const out = {
    full: await packedOrder(S, 'RT006', [['SKU-001', 'CASE', 2], ['SKU-002', 'PC', 20 + k]]),
    partial: await packedOrder(S, 'RT008', [['SKU-003', 'CASE', 3], ['SKU-004', 'PC', 12 + k]]),
    failed: await packedOrder(S, 'RT010', [['SKU-005', 'CASE', 2], ['SKU-007', 'PC', 10 + k]]),
    offline: await packedOrder(S, 'RT006', [['SKU-006', 'CASE', 1], ['SKU-004', 'PC', 6 + k]]),
  };
  const st = loadState();
  st.ch8 = out;
  saveState(st);
  return out;
}
if (process.argv[1].endsWith('c-flow2-setup.mjs') && process.argv[2] === 'orders8') console.log(JSON.stringify(await ordersForChapter8(), null, 1));

// ---------------------------------------------------------------- retailer portal user
export async function ensurePortalUser(code, phone, name) {
  const retailers = await listAll('owner', '/retailers');
  const r = retailers.find((x) => x.code === code);
  const existing = (await must('owner', 'GET', `/retailers/${r.id}/users`)).body;
  const list = existing.items ?? existing;
  if (list.some((u) => u.phone === phone && u.status === 'ACTIVE')) return r;
  if (!list.some((u) => u.phone === phone)) await must('owner', 'POST', `/retailers/${r.id}/users`, { name, phone });
  const hit = smsMessages().filter((x) => x.to === phone).map((x) => /invite#token=([A-Za-z0-9_-]{20,})/.exec(x.text)?.[1]).filter(Boolean);
  if (!hit.length) throw new Error('no portal invitation SMS for ' + phone);
  const res = await fetch(URLS.PORTAL + '/api/v1/auth/invitations/accept', {
    method: 'POST', headers: { Origin: URLS.PORTAL, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: hit.at(-1), name }),
  });
  console.log('portal user accepted', code, res.status, res.status >= 300 ? await res.text() : '');
  return r;
}
if (process.argv[1].endsWith('c-flow2-setup.mjs') && process.argv[2] === 'portal') await ensurePortalUser('RT008', '+8801811000213', 'Rina Retailer');
