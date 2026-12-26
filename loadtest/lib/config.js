// Shared configuration, all from environment variables (k6 run -e NAME=value ...).
// Nothing here talks to a server.

const env = (name, fallback) => (__ENV[name] !== undefined && __ENV[name] !== '' ? __ENV[name] : fallback);
export const num = (name, fallback) => Number(env(name, String(fallback)));

// --- Where the cell is -----------------------------------------------------------------------
// Mode A (default): every tenant host resolves to the load balancer through k6's `hosts` option,
// so TLS and the Host header are exactly what a browser sends. Set RESOLVE_TO=<ip-or-ip:port>.
// Mode B: set BASE_URL (for example http://localhost:8080 for a local API) and the scripts send the
// tenant host in the Host header. Use it only where TLS does not matter.
export const BASE_URL = env('BASE_URL', '').replace(/\/$/, '');
export const RESOLVE_TO = env('RESOLVE_TO', '');
export const PUBLIC_SCHEME = env('PUBLIC_SCHEME', 'https'); // must equal the API's app.hosts.public-scheme
export const STAFF_DOMAIN = env('STAFF_DOMAIN', 'app.example.com');
export const PORTAL_DOMAIN = env('PORTAL_DOMAIN', 'shop.example.com');
export const HOST_PORT = env('HOST_PORT', ''); // only when the public URL has a port (local: 5173/5174)

// --- Which tenants ---------------------------------------------------------------------------
// TENANTS=synthetic-001,synthetic-002 or TENANT_PREFIX + TENANT_COUNT (synthetic-001 ...).
export function tenantList() {
  const explicit = env('TENANTS', '');
  if (explicit) return explicit.split(',').map((s) => s.trim()).filter(Boolean);
  const prefix = env('TENANT_PREFIX', 'synthetic-');
  const count = num('TENANT_COUNT', 5);
  const out = [];
  for (let i = 1; i <= count; i++) out.push(prefix + String(i).padStart(3, '0'));
  return out;
}

// --- Credentials -----------------------------------------------------------------------------
// Staff: the Owner of each tenant (holds every staff permission). The backend's synthetic seeder
// creates owner@<slug>.local with one shared password (see loadtest/README.md).
export const OWNER_EMAIL_TEMPLATE = env('OWNER_EMAIL_TEMPLATE', 'owner@{slug}.local');
export const OWNER_PASSWORD = env('OWNER_PASSWORD', '');
export const ownerEmail = (slug) => OWNER_EMAIL_TEMPLATE.replace('{slug}', slug);

// Retailer portal users (phone + SMS code). Phones follow loadtest/seed/portal-users.sql.
export const SMS_SINK_URL = env('SMS_SINK_URL', ''); // tools/sms-sink.mjs; empty disables portal scenarios
export const PORTAL_USERS_PER_TENANT = num('PORTAL_USERS_PER_TENANT', 2);
// PORTAL_PHONE_STYLE=loadtest : +88018<tenant 3 digits><n 5 digits>   (seed/portal-users.sql, API-seeded tenants)
// PORTAL_PHONE_STYLE=synth    : +8807<tenant 3 digits><n 6 digits>    (database/seed/synthetic_tenants.sql users)
export const PORTAL_PHONE_STYLE = env('PORTAL_PHONE_STYLE', 'loadtest');
export const portalPhone = (slug, n) => {
  const idx = String(parseInt((slug.match(/(\d+)$/) || [, '0'])[1], 10)).padStart(3, '0');
  return PORTAL_PHONE_STYLE === 'synth' ? '+8807' + idx + String(n).padStart(6, '0') : '+88018' + idx + String(n).padStart(5, '0');
};

// --- Sessions --------------------------------------------------------------------------------
// shared : setup() signs in a few sessions per tenant and all VUs reuse them (needs the API's
//          ACCESS_TOKEN_TTL longer than the test, see README; login limits make per-VU login impossible
//          at volume: 30 logins / 15 min / IP, 20 OTP requests / hour / IP).
// per-vu : every VU signs in once and refreshes its own session (only for small VU counts).
export const AUTH_MODE = env('AUTH_MODE', 'shared');
export const STAFF_SESSIONS_PER_TENANT = num('STAFF_SESSIONS_PER_TENANT', 1);

// --- Load shape ------------------------------------------------------------------------------
// ASSUMPTIONS to confirm with the product owner (PRD NFR: 100,000 orders/day at stage 1):
// peak hour carries PEAK_HOUR_SHARE of the daily orders; portal vs staff split.
export const DAILY_ORDERS = num('DAILY_ORDERS', 100000);
export const PEAK_HOUR_SHARE = num('PEAK_HOUR_SHARE', 0.15);
export const PORTAL_SHARE = num('PORTAL_SHARE', 0.3);
export const MULTIPLIER = num('MULTIPLIER', 1); // 1 = planned peak, 2 = 2x peak
export const peakOrdersPerSecond = () => (DAILY_ORDERS * PEAK_HOUR_SHARE) / 3600;

export const RAMP_UP = env('RAMP_UP', '5m');
export const HOLD = env('HOLD', '20m');
export const RAMP_DOWN = env('RAMP_DOWN', '2m');
export const PRE_ALLOCATED_VUS = num('PRE_ALLOCATED_VUS', 100);
export const MAX_VUS = num('MAX_VUS', 1000);

// --- Thresholds (PRD section 7: p95 < 300 ms reads, < 500 ms writes; error rate < 0.1%) -------
export const READ_P95_MS = num('READ_P95_MS', 300);
export const WRITE_P95_MS = num('WRITE_P95_MS', 500);
export const MAX_ERROR_RATE = num('MAX_ERROR_RATE', 0.001);

export const thresholds = () => ({
  'http_req_duration{kind:read}': [`p(95)<${READ_P95_MS}`],
  'http_req_duration{kind:write}': [`p(95)<${WRITE_P95_MS}`],
  unexpected_errors: [`rate<${MAX_ERROR_RATE}`],
  checks: ['rate>0.999'],
  dropped_iterations: ['count==0'], // the generator itself kept up with the arrival rate
});

// k6 `hosts` option for mode A.
export function hostsOption(slugs) {
  if (!RESOLVE_TO || BASE_URL) return {};
  const hosts = {};
  for (const slug of slugs) {
    hosts[`${slug}.${STAFF_DOMAIN}`] = RESOLVE_TO;
    hosts[`${slug}.${PORTAL_DOMAIN}`] = RESOLVE_TO;
  }
  return hosts;
}

export function requireConfig() {
  const problems = [];
  if (!BASE_URL && !RESOLVE_TO) problems.push('set BASE_URL (Host-header mode) or RESOLVE_TO (hosts mode)');
  if (!OWNER_PASSWORD) problems.push('set OWNER_PASSWORD (the seeded Owner password of the tenants)');
  if (problems.length) throw new Error('loadtest config: ' + problems.join('; '));
}
