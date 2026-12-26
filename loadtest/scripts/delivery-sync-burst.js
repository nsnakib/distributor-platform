// PQ-9.01 delivery-sync burst: many drivers regain signal at once and POST offline batches to
// POST /api/v1/deliveries/sync (up to 100 actions per batch, each with its own idempotency key).
// Phase 1 (burst):  DRIVERS VUs each send one batch of BATCH_SIZE CONFIRM actions at the same moment.
// Phase 2 (replay): the same batches are sent again; every action must come back DUPLICATE (idempotency).
// setup() builds DRIVERS x BATCH_SIZE real PENDING deliveries through the API (order -> pick -> trip ->
// dispatch), so it needs stock and several minutes. No rows are written outside the API.
import { check } from 'k6';
import { Trend, Rate, Counter } from 'k6/metrics';
import { baseOptions } from './_setup.js';
import { requireConfig, tenantList, num } from '../lib/config.js';
import { mintSessions } from '../lib/sessions.js';
import { staffLogin } from '../lib/auth.js';
import { discoverAll, restock } from '../lib/fixtures.js';
import { call, json, pick, uuid } from '../lib/http.js';

const DRIVERS = num('DRIVERS', 50);
const BATCH_SIZE = Math.min(100, num('BATCH_SIZE', 20));
const SYNC_P95_MS = num('SYNC_P95_MS', 2000); // proposed (not in the PRD): one batch of up to 100 actions
const syncAction = new Counter('sync_actions');
const syncBad = new Rate('sync_action_unexpected'); // REJECTED / RETRY / wrong outcome
const syncBatchMs = new Trend('sync_batch_duration', true);

export const options = baseOptions({
  scenarios: {
    burst: { executor: 'per-vu-iterations', vus: DRIVERS, iterations: 1, maxDuration: '10m', exec: 'burst' },
    replay: { executor: 'per-vu-iterations', vus: DRIVERS, iterations: 1, maxDuration: '10m', exec: 'replay', startTime: '3m' },
  },
  thresholds: {
    'http_req_duration{kind:sync}': [`p(95)<${SYNC_P95_MS}`],
    sync_action_unexpected: ['rate<0.001'],
    unexpected_errors: ['rate<0.001'],
    checks: ['rate>0.999'],
  },
});

function today() {
  return __ENV.TRIP_DATE || new Date().toISOString().slice(0, 10);
}

/** Creates `count` PENDING deliveries in one tenant; returns [{deliveryId, lines}] */
function buildDeliveries(owner, fx, count) {
  const orderIds = [];
  const routeOf = {};
  const retailerRoute = {};
  for (const r of fx.retailers) retailerRoute[r.id] = r.routeId;
  for (let i = 0; i < count; i++) {
    const retailer = pick(fx.retailers);
    const p = pick(fx.catalogue);
    const res = call('POST', '/api/v1/orders', owner, {
      body: { retailerId: retailer.id, warehouseId: fx.warehouseId, lines: [{ productId: p.productId, unitId: p.units[0].id, quantity: 1 + (i % 3) }], submit: true },
      idempotent: uuid(), expect: [409, 422], name: 'fixture order',
    });
    const o = json(res);
    if (res.status === 201 && o && o.status === 'ACCEPTED') {
      orderIds.push(o.id);
      routeOf[o.id] = retailerRoute[retailer.id];
    }
  }
  // pick every task of those orders
  const wanted = {};
  for (const id of orderIds) wanted[id] = true;
  let cursor;
  for (let page = 0; page < 20; page++) {
    const q = json(call('GET', '/api/v1/pick-tasks', owner, { query: { status: 'PENDING', limit: 200, cursor }, name: 'fixture pick list' }));
    if (!q) break;
    for (const t of q.items) {
      if (!wanted[t.orderId]) continue;
      const started = json(call('POST', `/api/v1/pick-tasks/${t.id}/start`, owner, { idempotent: uuid(), name: 'fixture pick start' }));
      if (!started) continue;
      for (const l of started.lines) call('POST', `/api/v1/pick-tasks/${t.id}/lines/${l.id}/pick`, owner, { body: { quantityPickedBase: l.quantityToPickBase }, name: 'fixture pick line' });
      call('POST', `/api/v1/pick-tasks/${t.id}/complete`, owner, { idempotent: uuid(), name: 'fixture pick complete' });
    }
    cursor = q.nextCursor;
    if (!cursor) break;
  }
  // one trip per route, at most 100 orders each
  const byRoute = {};
  for (const id of orderIds) (byRoute[routeOf[id]] = byRoute[routeOf[id]] || []).push(id);
  const out = [];
  for (const routeId of Object.keys(byRoute)) {
    const ids = byRoute[routeId];
    for (let i = 0; i < ids.length; i += 100) {
      const trip = json(call('POST', '/api/v1/delivery-trips', owner, {
        body: { routeId, driverId: owner.userId, tripDate: today(), orderIds: ids.slice(i, i + 100) },
        idempotent: uuid(), expect: [409, 422], name: 'fixture trip',
      }));
      if (!trip) continue;
      const dispatched = json(call('POST', `/api/v1/delivery-trips/${trip.id}/dispatch`, owner, { idempotent: uuid(), expect: [409, 422], name: 'fixture dispatch' }));
      if (!dispatched) continue;
      for (const d of dispatched.deliveries) {
        const detail = json(call('GET', `/api/v1/deliveries/${d.id}`, owner, { name: 'fixture delivery' }));
        if (detail) out.push({ deliveryId: d.id, lines: detail.lines.filter((l) => l.dispatchedBase > 0).map((l) => ({ orderLineId: l.orderLineId, deliveredBase: l.dispatchedBase })) });
      }
    }
  }
  return out;
}

export function setup() {
  requireConfig();
  const slugs = tenantList();
  const pool = mintSessions(slugs, { portal: false });
  const owners = {};
  for (const slug of slugs) owners[slug] = (pool.staff[slug] || [])[0] || staffLogin(slug);
  const fx = discoverAll(owners, slugs);
  const need = DRIVERS * BATCH_SIZE;
  const perTenant = Math.ceil(need / slugs.length);
  const deliveries = [];
  for (const slug of slugs) {
    restock(owners[slug], fx[slug], num('RESTOCK_QUANTITY', 100000));
    for (const d of buildDeliveries(owners[slug], fx[slug], perTenant)) deliveries.push(Object.assign({ tenant: slug }, d));
  }
  // one batch per driver, a batch never mixes tenants (the tenant comes from the host)
  const batches = [];
  for (const slug of slugs) {
    const mine = deliveries.filter((d) => d.tenant === slug);
    for (let i = 0; i < mine.length; i += BATCH_SIZE) batches.push({ tenant: slug, deliveries: mine.slice(i, i + BATCH_SIZE) });
  }
  const now = Date.now();
  const planned = batches.slice(0, DRIVERS).map((b) => ({
    tenant: b.tenant,
    actions: b.deliveries.map((d, i) => ({
      idempotencyKey: uuid(),
      sequence: i + 1,
      type: 'CONFIRM',
      deliveryId: d.deliveryId,
      occurredAt: new Date(now - 60000 + i * 1000).toISOString(),
      lines: d.lines,
      receivedBy: 'loadtest',
    })),
  }));
  return { owners, planned, built: deliveries.length, wanted: need };
}

function send(data, expectedOutcome) {
  const b = data.planned[__VU - 1];
  if (!b) return;
  const s = data.owners[b.tenant];
  const res = call('POST', '/api/v1/deliveries/sync', s, { body: { deviceId: `loadtest-${__VU}`, actions: b.actions }, kind: 'sync', name: 'sync batch' });
  syncBatchMs.add(res.timings.duration);
  const body = json(res);
  check(res, { 'sync 200 with one result per action': () => res.status === 200 && body && body.results.length === b.actions.length });
  if (!body) return;
  for (const r of body.results) {
    syncAction.add(1);
    syncBad.add(!(r.outcome === expectedOutcome));
  }
}

export function burst(data) { send(data, 'APPLIED'); }
export function replay(data) { send(data, 'DUPLICATE'); }
