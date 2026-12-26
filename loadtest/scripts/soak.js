// PQ-9.01 4-hour soak: the peak mix (MULTIPLIER, default 1) held for SOAK_HOLD (default 4h).
// Watch during the run (README): JVM heap and GC, Hikari pool, DB connections, disk growth, outbox
// backlog, p95 drift between hour 1 and hour 4. The API's ACCESS_TOKEN_TTL must exceed the run
// (AUTH_MODE=shared) or use AUTH_MODE=per-vu.
import { baseOptions, prepare } from './_setup.js';
import { ctxOf, arrival } from '../lib/shape.js';
import { thresholds, peakOrdersPerSecond, PORTAL_SHARE, MULTIPLIER, SMS_SINK_URL, num } from '../lib/config.js';
import * as flows from '../lib/flows.js';

const hold = __ENV.SOAK_HOLD || '4h';
const shape = { rampUp: '10m', hold, rampDown: '5m' };
const orders = peakOrdersPerSecond() * MULTIPLIER;
const scenarios = {
  staff_order: arrival(orders * (1 - PORTAL_SHARE), 'staffOrder', shape),
  approve_queue: arrival(orders * num('HOLD_SHARE', 0.1), 'approveQueue', shape),
  pick_list: arrival(orders * num('PICK_SHARE', 1), 'pickList', shape),
  payments_view: arrival(num('PAYMENTS_VIEW_PER_SEC', 1) * MULTIPLIER, 'paymentsView', shape),
  dashboards: arrival(num('DASHBOARDS_PER_SEC', 3) * MULTIPLIER, 'dashboards', shape),
};
if (SMS_SINK_URL) scenarios.portal_order = arrival(orders * PORTAL_SHARE, 'portalOrder', shape);

export const options = baseOptions({ scenarios, thresholds: thresholds() });

export function setup() {
  return prepare({ portal: !!SMS_SINK_URL });
}

export function staffOrder(d) { flows.staffOrder(ctxOf(d)); }
export function approveQueue(d) { flows.approveQueue(ctxOf(d)); }
export function pickList(d) { flows.pickList(ctxOf(d)); }
export function paymentsView(d) { flows.payments(ctxOf(d), false); }
export function dashboards(d) { flows.dashboard(ctxOf(d)); }
export function portalOrder(d) { flows.portalOrder(ctxOf(d)); }
