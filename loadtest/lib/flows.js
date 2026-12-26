// The user journeys. Every flow is one k6 iteration. Routes and payloads come from
// backend/src/main/resources/openapi/api-v1.yaml. `expect` lists the business answers a flow tolerates
// (they are counted in business_refusals, not in unexpected_errors).
import { sleep } from 'k6';
import { call, json, etagOf, pick, uuid } from './http.js';
import { sessionFor } from './sessions.js';

const BUSINESS = [409, 412, 422]; // STOCK_INSUFFICIENT, credit/discount holds, CART_VERSION_CONFLICT, SoD refusals

function lines(fx, max) {
  const n = 1 + Math.floor(Math.random() * max);
  const out = [];
  const used = {};
  for (let i = 0; i < n; i++) {
    const p = pick(fx.catalogue);
    if (used[p.productId]) continue;
    used[p.productId] = true;
    out.push({ productId: p.productId, unitId: pick(p.units).id, quantity: 1 + Math.floor(Math.random() * 5) });
  }
  return out;
}

/** Retailer on the portal: browse, fill the cart, check out, look at the order. */
export function portalOrder(ctx) {
  const s = sessionFor(ctx.pool, ctx.slug, 'portal');
  if (!s) return false;
  const cat = json(call('GET', '/api/v1/portal/catalogue', s, { query: { limit: 50 }, name: 'portal catalogue' }));
  if (!cat || !cat.items.length) return true;
  sleep(0.3);
  const cartRes = call('GET', '/api/v1/portal/cart', s, { name: 'portal cart get' });
  const items = [];
  for (let i = 0; i < 1 + Math.floor(Math.random() * 3); i++) {
    const p = pick(cat.items);
    const unit = (p.units || []).find((u) => u.price && p.availability !== 'OUT');
    if (unit) items.push({ productId: p.id, unitId: unit.id, quantity: 1 + Math.floor(Math.random() * 4) });
  }
  if (!items.length) return true;
  const put = call('PUT', '/api/v1/portal/cart', s, {
    body: { items },
    ifMatch: etagOf(cartRes) || '"0"',
    expect: BUSINESS,
    name: 'portal cart put',
  });
  const cart = json(put);
  if (put.status !== 200 || !cart) return true;
  sleep(0.5);
  const order = call('POST', '/api/v1/portal/orders', s, {
    body: { cartVersion: cart.version, reduceToAvailable: true },
    idempotent: uuid(),
    expect: BUSINESS,
    name: 'portal checkout',
  });
  const placed = json(order);
  if (order.status === 201 && placed) call('GET', `/api/v1/portal/orders/${placed.id}`, s, { name: 'portal order get' });
  return true;
}

/** Sales rep / back office: capture an order for a retailer and submit it. */
export function staffOrder(ctx) {
  const s = sessionFor(ctx.pool, ctx.slug, 'staff');
  const fx = ctx.fx[ctx.slug];
  call('GET', '/api/v1/retailers', s, { query: { limit: 20 }, name: 'retailers list' });
  call('GET', '/api/v1/products', s, { query: { limit: 20 }, name: 'products list' });
  const retailer = pick(fx.retailers);
  const res = call('POST', '/api/v1/orders', s, {
    body: { retailerId: retailer.id, warehouseId: fx.warehouseId, lines: lines(fx, 4), submit: true },
    idempotent: uuid(),
    expect: BUSINESS,
    name: 'orders create+submit',
  });
  const order = json(res);
  if (res.status === 201 && order) call('GET', `/api/v1/orders/${order.id}`, s, { name: 'orders get' });
}

/** Approver: work the ON_HOLD queue. Separation of duties can refuse (422); that is tolerated. */
export function approveQueue(ctx) {
  const s = sessionFor(ctx.pool, ctx.slug, 'staff');
  const held = json(call('GET', '/api/v1/orders', s, { query: { status: 'ON_HOLD', limit: 20 }, name: 'orders on hold' }));
  if (held && held.items.length) {
    const o = pick(held.items);
    call('POST', `/api/v1/orders/${o.id}/approve`, s, { body: { note: 'loadtest' }, idempotent: uuid(), expect: BUSINESS, name: 'orders approve' });
  }
}

/** Warehouse: list the pick queue, pick one task through to PACKED. */
export function pickList(ctx) {
  const s = sessionFor(ctx.pool, ctx.slug, 'staff');
  const q = json(call('GET', '/api/v1/pick-tasks', s, { query: { status: 'PENDING,IN_PROGRESS', limit: 20 }, name: 'pick-tasks list' }));
  if (!q || !q.items.length) return;
  const t = pick(q.items);
  const started = call('POST', `/api/v1/pick-tasks/${t.id}/start`, s, { idempotent: uuid(), expect: BUSINESS, name: 'pick-tasks start' });
  const task = json(started);
  if (started.status !== 200 || !task) return;
  for (const line of task.lines) {
    call('POST', `/api/v1/pick-tasks/${t.id}/lines/${line.id}/pick`, s, {
      body: { quantityPickedBase: line.quantityToPickBase },
      expect: BUSINESS,
      name: 'pick-tasks pick line',
    });
  }
  call('POST', `/api/v1/pick-tasks/${t.id}/complete`, s, { idempotent: uuid(), expect: BUSINESS, name: 'pick-tasks complete' });
}

/** Accountant: payments list, and now and then record one. */
export function payments(ctx, record) {
  const s = sessionFor(ctx.pool, ctx.slug, 'staff');
  call('GET', '/api/v1/payments', s, { query: { limit: 20 }, name: 'payments list' });
  call('GET', '/api/v1/receivables/balances', s, { query: { limit: 20 }, name: 'receivable balances' });
  if (record) {
    const fx = ctx.fx[ctx.slug];
    call('POST', '/api/v1/payments', s, {
      body: {
        retailerId: pick(fx.retailers).id,
        amount: { amountMinor: 10000 + Math.floor(Math.random() * 90000), currency: 'BDT' },
        method: 'CASH',
        paidOn: new Date().toISOString().slice(0, 10),
        note: 'loadtest',
      },
      idempotent: uuid(),
      expect: BUSINESS,
      name: 'payments record',
    });
  }
}

/** Owner dashboard and the lists around it (served from cache for 60 s per the API contract). */
export function dashboard(ctx) {
  const s = sessionFor(ctx.pool, ctx.slug, 'staff');
  call('GET', '/api/v1/dashboard/summary', s, { name: 'dashboard summary' });
  call('GET', '/api/v1/orders', s, { query: { sort: '-createdAt', limit: 20 }, name: 'orders list' });
  call('GET', '/api/v1/stock/balances', s, { query: { limit: 20 }, name: 'stock balances' });
}
