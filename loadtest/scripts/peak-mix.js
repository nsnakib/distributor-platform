// PQ-9.01 peak mix: portal orders, staff orders, approvals, pick lists, payments, dashboards.
//   MULTIPLIER=1  planned peak            MULTIPLIER=2  2x peak (gate G4)
// Rates derive from DAILY_ORDERS x PEAK_HOUR_SHARE (assumptions in lib/config.js, capacity report
// template section 2). Everything is an open model (arrival rate), so a slow server cannot slow the load.
import { baseOptions, prepare } from './_setup.js';
import { ctxOf, arrival } from '../lib/shape.js';
import { thresholds, peakOrdersPerSecond, PORTAL_SHARE, MULTIPLIER, SMS_SINK_URL, num } from '../lib/config.js';
import * as flows from '../lib/flows.js';

const orders = peakOrdersPerSecond() * MULTIPLIER; // orders per second
const scenarios = {
  staff_order: arrival(orders * (1 - PORTAL_SHARE), 'staffOrder'),
  approve_queue: arrival(orders * num('HOLD_SHARE', 0.1), 'approveQueue'),
  pick_list: arrival(orders * num('PICK_SHARE', 1), 'pickList'),
  payments_view: arrival(num('PAYMENTS_VIEW_PER_SEC', 1) * MULTIPLIER, 'paymentsView'),
  payments_record: arrival(num('PAYMENTS_RECORD_PER_SEC', 0.2) * MULTIPLIER, 'paymentsRecord'),
  dashboards: arrival(num('DASHBOARDS_PER_SEC', 3) * MULTIPLIER, 'dashboards'),
};
if (SMS_SINK_URL) scenarios.portal_order = arrival(orders * PORTAL_SHARE, 'portalOrder');

export const options = baseOptions({ scenarios, thresholds: thresholds() });

export function setup() {
  return prepare({ portal: !!SMS_SINK_URL });
}

export function staffOrder(d) { flows.staffOrder(ctxOf(d)); }
export function approveQueue(d) { flows.approveQueue(ctxOf(d)); }
export function pickList(d) { flows.pickList(ctxOf(d)); }
export function paymentsView(d) { flows.payments(ctxOf(d), false); }
export function paymentsRecord(d) { flows.payments(ctxOf(d), true); }
export function dashboards(d) { flows.dashboard(ctxOf(d)); }
export function portalOrder(d) { flows.portalOrder(ctxOf(d)); }
