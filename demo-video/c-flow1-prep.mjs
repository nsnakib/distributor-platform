// Data preparation through the API (no UI) for chapters 6 and 7 of version C. Uses only RT001-RT005.
import { api } from './c-flow1-api.mjs';

export const RT = {
  RT001: '01a2a176-99c1-764c-9849-6e1eb5fed581', RT002: '01a2a176-99ca-75aa-a9cb-731198247bba',
  RT003: '01a2a176-99cb-73ba-8ada-ed8aab2e327f', RT004: '01a2a176-99cc-77d1-b905-f8c4b920b2fb',
  RT005: '01a2a176-99cd-744e-830a-239d88db3256',
};
let units;
/** { 'SKU-003': { id, PC, CASE } } */
export async function productUnits() {
  if (units) return units;
  units = {};
  for (const p of (await api('GET', '/products?limit=100')).body.items.filter((x) => /^SKU-0(0[1-9]|10)$/.test(x.sku))) {
    const u = (await api('GET', `/products/${p.id}/units`)).body.items;
    units[p.sku] = { id: p.id, PC: u.find((x) => x.unitName === 'PC').id, CASE: u.find((x) => x.unitName === 'CASE').id };
  }
  return units;
}
export const line = (U, sku, unit, quantity) => ({ productId: U[sku].id, unitId: U[sku][unit], quantity });

export async function setCredit(retailerId, creditLimitMinor) {
  const g = await api('GET', `/retailers/${retailerId}`);
  const r = await api('PUT', `/retailers/${retailerId}/credit`, { creditLimitMinor, priceListId: g.body.priceListId }, { 'If-Match': g.etag });
  if (r.status !== 200) throw new Error('credit ' + r.status + JSON.stringify(r.body));
  return r.body;
}

/** Orders that the office chapter works on: one held for credit, one held as duplicate, one plain accepted order. */
export async function cleanupLeftovers(retailers = [RT.RT002, RT.RT003, RT.RT004]) {
  for (const rid of retailers) {
    for (const o of (await api('GET', `/orders?retailerId=${rid}&limit=100`)).body.items) {
      if (o.status === 'ON_HOLD') await api('POST', `/orders/${o.id}/reject`, { reason: 'cleanup of recording data' });
      else if (o.status === 'ACCEPTED') await api('POST', `/orders/${o.id}/cancel`, { reason: 'cleanup of recording data' });
    }
  }
  // open short-pick discrepancies of SKU-006 (only ever created by the flow1 picking scene)
  for (const d of (await api('GET', '/discrepancies?status=OPEN&type=SHORT_PICK&limit=100')).body.items) {
    if (d.sku === 'SKU-006' || d.product?.sku === 'SKU-006' || d.productName === 'Product 6')
      await api('POST', `/discrepancies/${d.id}/resolve`, { resolution: 'NO_ACTION', note: 'cleanup of recording data' });
  }
}
export async function prepOfficeOrders(state) {
  await cleanupLeftovers();
  const U = await productUnits();
  const n = 3 + Math.floor(Math.random() * 40); // random so repeated takes never look like duplicates of each other
  await setCredit(RT.RT002, 200000); // BDT 2,000: a small limit so the next order exceeds it
  const hold = await api('POST', '/orders', { retailerId: RT.RT002, submit: true, note: 'Large order, small credit limit', lines: [line(U, 'SKU-007', 'CASE', 2), line(U, 'SKU-008', 'PC', n)] });
  const mk = () => api('POST', '/orders', { retailerId: RT.RT004, submit: true, lines: [line(U, 'SKU-009', 'PC', n + 1), line(U, 'SKU-010', 'PC', 6)] });
  const first = await mk();
  const dup = await mk();
  state.holdCredit = hold.body.orderNo; state.holdCreditId = hold.body.id;
  state.dupFirst = first.body.orderNo; state.dupFirstId = first.body.id;
  state.dupHeld = dup.body.orderNo; state.dupHeldId = dup.body.id;
  console.log('prep:', hold.body.orderNo, hold.body.status, hold.body.holdReasons, '|', first.body.orderNo, first.body.status, '|', dup.body.orderNo, dup.body.status, dup.body.holdReasons);
  return { hold: hold.body, first: first.body, dup: dup.body };
}
export async function restoreCredit() { await setCredit(RT.RT002, null); }

/** Earlier takes leave "I paid" notices of RT001 waiting: settle them (alternately confirm / not accept) so only the new take's notice is pending. */
export async function settleOldPayments() {
  const pend = (await api('GET', '/payments?status=PENDING_VERIFICATION&limit=100')).body.items
    .filter((p) => /^TRX-FLOW1-/.test(p.reference || ''))
    .sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  let i = 0;
  for (const p of pend) {
    const g = await api('GET', `/payments/${p.id}`);
    const h = g.etag ? { 'If-Match': g.etag } : {};
    i++;
    const r = await api('POST', `/payments/${p.id}/reject`, { reason: 'Reference not found in the bank statement' }, h);
    console.log('payment', p.reference, r.status);
  }
}

/** Order -> pick -> trip -> delivery -> invoice, all through the API, so a retailer has delivered history. */
export async function deliveredHistoryOrder(retailerId, routeId, driverEmail, lines, note) {
  const U = await productUnits();
  const o = (await api('POST', '/orders', { retailerId, submit: true, note, lines: lines.map(([sku, unit, q]) => line(U, sku, unit, q)) })).body;
  const t = (await api('GET', '/pick-tasks?limit=100')).body.items.find((x) => x.orderId === o.id);
  await api('POST', `/pick-tasks/${t.id}/start`);
  for (const l of (await api('GET', `/pick-tasks/${t.id}`)).body.lines) await api('POST', `/pick-tasks/${t.id}/lines/${l.id}/pick`, { quantityPickedBase: l.quantityBase ?? l.quantityToPickBase ?? l.quantityOrderedBase });
  await api('POST', `/pick-tasks/${t.id}/complete`);
  const drv = (await api('GET', '/users?limit=100')).body.items.find((u) => u.email === driverEmail);
  const trip = (await api('POST', '/delivery-trips', { routeId, driverId: drv.id, tripDate: new Date().toISOString().slice(0, 10), vehicleNote: 'Flow1 history trip', orderIds: [o.id] })).body;
  await api('POST', `/delivery-trips/${trip.id}/dispatch`);
  const d = (await api('GET', `/deliveries?tripId=${trip.id}`)).body.items[0];
  const full = (await api('GET', `/orders/${o.id}`)).body;
  const c = await api('POST', `/deliveries/${d.id}/confirm`, { occurredAt: new Date().toISOString(), receivedBy: 'Karim', lines: full.lines.map((l) => ({ orderLineId: l.id, deliveredBase: l.quantityBase })) });
  await api('POST', `/delivery-trips/${trip.id}/mark-returned`);
  return { order: o.orderNo, delivery: c.status, invoice: c.body.invoice?.invoiceNo };
}
