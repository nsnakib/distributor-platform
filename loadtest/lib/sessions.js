// Session pool: minted once in setup() (AUTH_MODE=shared) or per VU (AUTH_MODE=per-vu).
import { AUTH_MODE, STAFF_SESSIONS_PER_TENANT, PORTAL_USERS_PER_TENANT, SMS_SINK_URL } from './config.js';
import { staffLogin, portalLogin, refresh } from './auth.js';

/** setup(): returns { staff: {slug: [session...]}, portal: {slug: [session...]} }. */
export function mintSessions(slugs, { portal = true } = {}) {
  const pool = { staff: {}, portal: {} };
  if (AUTH_MODE !== 'shared') return pool;
  for (const slug of slugs) {
    pool.staff[slug] = [];
    for (let i = 0; i < STAFF_SESSIONS_PER_TENANT; i++) pool.staff[slug].push(staffLogin(slug));
    if (portal && SMS_SINK_URL) {
      pool.portal[slug] = [];
      for (let n = 1; n <= PORTAL_USERS_PER_TENANT; n++) pool.portal[slug].push(portalLogin(slug, n));
    }
  }
  return pool;
}

const own = { staff: {}, portal: {} }; // per-vu cache (module state is per VU in k6)

/** Returns a usable session for the tenant, or null when none exists (e.g. portal disabled). */
export function sessionFor(pool, slug, surface) {
  if (AUTH_MODE === 'shared') {
    const list = (pool[surface] && pool[surface][slug]) || [];
    return list.length ? list[(__VU + __ITER) % list.length] : null;
  }
  let s = own[surface][slug];
  if (!s) {
    if (surface === 'portal' && !SMS_SINK_URL) return null;
    s = own[surface][slug] = surface === 'staff' ? staffLogin(slug) : portalLogin(slug, 1 + (__VU % PORTAL_USERS_PER_TENANT));
  } else if (s.expiresAtMs - Date.now() < 60000) {
    const next = refresh(s);
    if (next) own[surface][slug] = next;
  }
  return own[surface][slug];
}
