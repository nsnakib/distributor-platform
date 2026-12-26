// Sign-in for staff (email + password) and retailers (phone + SMS code), and token refresh.
// Contract: backend/src/main/resources/openapi/api-v1.yaml (/auth/login, /portal/auth/otp/*,
// /auth/refresh) and ADR 0013: the refresh token and the CSRF token are host-only cookies
// (__Host-rt, __Host-csrf); the access token is a bearer token. Cookies are handled by hand because
// k6's jar keys cookies by URL host, not by the tenant Host header.
import http from 'k6/http';
import { sleep } from 'k6';
import { OWNER_PASSWORD, ownerEmail, SMS_SINK_URL, portalPhone } from './config.js';
import { baseHeaders, urlFor, json } from './http.js';

const NO_JAR = () => new http.CookieJar();

function cookieValue(res, name) {
  const list = res.cookies && res.cookies[name];
  return list && list.length ? list[0].value : undefined;
}

function toSession(slug, surface, res) {
  const body = json(res);
  if (res.status !== 200 || !body) return null;
  return {
    tenant: slug,
    surface,
    accessToken: body.accessToken,
    expiresAtMs: Date.now() + body.expiresIn * 1000,
    userId: body.user && body.user.id,
    roles: body.user && body.user.roles,
    refresh: cookieValue(res, '__Host-rt'),
    csrf: cookieValue(res, '__Host-csrf'),
  };
}

function post(slug, surface, path, payload, headers = {}) {
  return http.post(urlFor(slug, surface, path), JSON.stringify(payload), {
    headers: Object.assign(baseHeaders(slug, surface), { 'Content-Type': 'application/json' }, headers),
    jar: NO_JAR(),
    tags: { kind: 'auth', name: path },
  });
}

/** Staff login. Honours 429/423 Retry-After (login limits are per IP: 30 / 15 min). */
export function staffLogin(slug, attempts = 40) {
  for (let i = 0; i < attempts; i++) {
    const res = post(slug, 'staff', '/api/v1/auth/login', { email: ownerEmail(slug), password: OWNER_PASSWORD });
    const session = toSession(slug, 'staff', res);
    if (session) return session;
    if (res.status === 429 || res.status === 423) {
      sleep(Math.min(Number(res.headers['Retry-After'] || 30), 120));
      continue;
    }
    throw new Error(`staff login ${slug} failed: ${res.status} ${String(res.body).slice(0, 200)}`);
  }
  throw new Error(`staff login ${slug}: gave up after rate limiting`);
}

/** Retailer login: request a code, read it from the SMS sink (tools/sms-sink.mjs), verify. */
export function portalLogin(slug, n, attempts = 40) {
  if (!SMS_SINK_URL) throw new Error('portal login needs SMS_SINK_URL (see README)');
  const phone = portalPhone(slug, n);
  for (let i = 0; i < attempts; i++) {
    const req = post(slug, 'portal', '/api/v1/portal/auth/otp/request', { phone });
    if (req.status === 429) {
      sleep(Math.min(Number(req.headers['Retry-After'] || 60), 300));
      continue;
    }
    const challenge = json(req);
    if (req.status !== 202 || !challenge) throw new Error(`otp request ${slug} ${phone}: ${req.status}`);
    let code;
    for (let wait = 0; wait < 10 && !code; wait++) {
      const sms = http.get(`${SMS_SINK_URL}/last?to=${encodeURIComponent(phone)}`, { tags: { kind: 'auth', name: 'sms-sink' } });
      const m = sms.status === 200 ? String(sms.body).match(/\b(\d{6})\b/) : null;
      if (m) code = m[1];
      else sleep(0.5);
    }
    if (!code) throw new Error(`no SMS code for ${phone} (is the API's SMS gateway pointed at the sink?)`);
    const ver = post(slug, 'portal', '/api/v1/portal/auth/otp/verify', { challengeId: challenge.challengeId, code });
    const session = toSession(slug, 'portal', ver);
    if (session) return session;
    if (ver.status === 429) {
      sleep(60);
      continue;
    }
    throw new Error(`otp verify ${slug} ${phone}: ${ver.status}`);
  }
  throw new Error(`portal login ${slug}: gave up after rate limiting`);
}

/** Rotates the refresh token (per-vu mode). Returns the updated session or null. */
export function refresh(session) {
  const cookie = `__Host-rt=${session.refresh}; __Host-csrf=${session.csrf}`;
  const res = http.post(urlFor(session.tenant, session.surface, '/api/v1/auth/refresh'), null, {
    headers: Object.assign(baseHeaders(session.tenant, session.surface), { Cookie: cookie, 'X-CSRF-Token': session.csrf }),
    jar: NO_JAR(),
    tags: { kind: 'auth', name: '/api/v1/auth/refresh' },
  });
  const next = toSession(session.tenant, session.surface, res);
  return next ? Object.assign(session, next) : null;
}
