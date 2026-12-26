// Small API helper for the flow1 recording (login + JSON calls through the staff dev server proxy).
import crypto from 'node:crypto';
import fs from 'node:fs';
export const STAFF = 'http://synthetic-001.app.localhost:5173';
export const PORTAL = 'http://synthetic-001.shop.localhost:5174';
export const OWNER = { email: 'owner@synthetic-001.local', password: 'synthetic-owner-password' };
const ORIGIN = { Origin: STAFF };
let token;
const TOKEN_FILE = new URL('./version-c/.flow1-api-token.json', import.meta.url);
const exp = (t) => JSON.parse(Buffer.from(t.split('.')[1], 'base64url').toString()).exp * 1000;
export async function login(who = OWNER) {
  try { const c = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8')); if (c.who === who.email && exp(c.token) - Date.now() > 60000) return (token = c.token); } catch {}
  for (let i = 0; i < 12; i++) {
    const r = await fetch(STAFF + '/api/v1/auth/login', { method: 'POST', headers: { ...ORIGIN, 'Content-Type': 'application/json' }, body: JSON.stringify(who) });
    const j = await r.json();
    if (j.accessToken) { token = j.accessToken; fs.writeFileSync(TOKEN_FILE, JSON.stringify({ who: who.email, token })); return token; }
    if (r.status !== 429) throw new Error('login failed ' + JSON.stringify(j));
    await new Promise((res) => setTimeout(res, 15000)); // the platform throttles sign-ins
  }
  throw new Error('login still throttled');
}
export async function api(method, path, body, headers = {}, retried = false) {
  if (!token) await login();
  const h = { ...ORIGIN, Authorization: 'Bearer ' + token, ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (method !== 'GET') h['Idempotency-Key'] = h['Idempotency-Key'] ?? crypto.randomUUID();
  const r = await fetch(STAFF + '/api/v1' + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  if (r.status === 401 && !retried) { token = undefined; try { fs.unlinkSync(TOKEN_FILE); } catch {} return api(method, path, body, headers, true); }
  return { status: r.status, etag: r.headers.get('etag'), body: json };
}
