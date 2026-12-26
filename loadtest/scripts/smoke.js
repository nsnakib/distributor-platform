// One iteration of every flow, 1 VU. Run this first against a new environment; it proves the
// scripts match the API before any volume is generated.
//   k6 run -e BASE_URL=http://localhost:8080 -e PUBLIC_SCHEME=http -e STAFF_DOMAIN=app.localhost \
//          -e TENANTS=demo -e OWNER_EMAIL_TEMPLATE=owner@demo.local -e OWNER_PASSWORD=demo-owner-password \
//          loadtest/scripts/smoke.js
import { baseOptions, prepare } from './_setup.js';
import { ctxOf } from '../lib/shape.js';
import { thresholds } from '../lib/config.js';
import * as flows from '../lib/flows.js';

export const options = baseOptions({
  scenarios: { smoke: { executor: 'per-vu-iterations', vus: 1, iterations: 1, maxDuration: '5m' } },
  thresholds: Object.assign(thresholds(), { dropped_iterations: [] }),
});

export function setup() {
  return prepare();
}

export default function (data) {
  const ctx = ctxOf(data);
  flows.dashboard(ctx);
  flows.staffOrder(ctx);
  flows.approveQueue(ctx);
  flows.pickList(ctx);
  flows.payments(ctx, true);
  flows.portalOrder(ctx); // returns false (skipped) without SMS_SINK_URL
}
