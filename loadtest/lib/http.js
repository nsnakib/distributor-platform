// Request helper: tenant host, Origin, bearer token, idempotency, metric tags and error accounting.
import http from 'k6/http';
import { check } from 'k6';
import { Rate, Counter } from 'k6/metrics';
import { BASE_URL, PUBLIC_SCHEME, STAFF_DOMAIN, PORTAL_DOMAIN, HOST_PORT } from './config.js';

// A request is an "unexpected error" when it is a network failure, a 5xx, or a 4xx that the flow did
// not list as an acceptable business answer (401/403/429 are never acceptable: they mean the test
// itself is wrong or a limit was hit).
export const unexpectedErrors = new Rate('unexpected_errors');
export const businessRefusals = new Counter('business_refusals'); // 409/412/422 the flow tolerates
export const rateLimited = new Counter('rate_limited_429');

export function uuid() {
  // RFC 4122 v4 from Math.random: enough for idempotency keys in a load test.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function hostOf(slug, surface) {
  const domain = surface === 'portal' ? PORTAL_DOMAIN : STAFF_DOMAIN;
  return `${slug}.${domain}${HOST_PORT ? ':' + HOST_PORT : ''}`;
}

export function urlFor(slug, surface, path) {
  return BASE_URL ? BASE_URL + path : `${PUBLIC_SCHEME}://${hostOf(slug, surface)}${path}`;
}

export function baseHeaders(slug, surface) {
  const host = hostOf(slug, surface);
  const headers = {
    Accept: 'application/json',
    'Accept-Language': 'en',
    // State-changing browser requests must carry Origin == the host's own origin (OriginFilter).
    Origin: `${PUBLIC_SCHEME}://${host}`,
  };
  if (BASE_URL) headers.Host = host;
  return headers;
}

/**
 * opts: { body, kind: 'read'|'write', name, idempotent: true|false|'key', ifMatch, expect: [status...],
 *         query: {k: v}, headers: {} }
 * `expect` lists non-2xx statuses that are acceptable business answers for this call.
 */
export function call(method, path, session, opts = {}) {
  const headers = Object.assign(baseHeaders(session.tenant, session.surface), opts.headers || {});
  if (session.accessToken) headers.Authorization = `Bearer ${session.accessToken}`;
  let body = null;
  if (opts.body !== undefined) {
    body = JSON.stringify(opts.body);
    headers['Content-Type'] = 'application/json';
  }
  if (opts.idempotent) headers['Idempotency-Key'] = typeof opts.idempotent === 'string' ? opts.idempotent : uuid();
  if (opts.ifMatch) headers['If-Match'] = opts.ifMatch;
  let url = urlFor(session.tenant, session.surface, path);
  if (opts.query) {
    const q = Object.keys(opts.query)
      .filter((k) => opts.query[k] !== undefined)
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(opts.query[k])}`)
      .join('&');
    if (q) url += (url.includes('?') ? '&' : '?') + q;
  }
  const expect = opts.expect || [];
  const res = http.request(method, url, body, {
    headers,
    tags: { kind: opts.kind || (method === 'GET' ? 'read' : 'write'), name: opts.name || path.replace(/[0-9a-f-]{36}/g, ':id') },
    responseCallback: http.expectedStatuses({ min: 200, max: 399 }, ...expect),
  });
  const ok = res.status >= 200 && res.status < 400;
  const tolerated = expect.indexOf(res.status) !== -1;
  if (res.status === 429) rateLimited.add(1);
  if (tolerated) businessRefusals.add(1);
  unexpectedErrors.add(!(ok || tolerated));
  check(res, { [`${method} ${opts.name || path} status ok`]: () => ok || tolerated });
  return res;
}

export function json(res) {
  try {
    return res.json();
  } catch (e) {
    return null;
  }
}

export const etagOf = (res) => res.headers.ETag || res.headers.Etag || undefined;

export function pick(array) {
  return array[Math.floor(Math.random() * array.length)];
}
