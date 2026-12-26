// Per-tenant reference data discovered through the API in setup() (no direct database access):
// warehouse, retailers (with their route), products with unit ids. Shapes: OpenAPI Product (units only
// on GET /products/{id}), Retailer.routeId, WarehousePage.
import { call, json, uuid } from './http.js';

/** Reads what the order flows need for one tenant using an Owner session. */
export function discover(staff, { retailers = 30, products = 10 } = {}) {
  const wh = json(call('GET', '/api/v1/warehouses', staff, { query: { limit: 1 }, name: 'setup warehouses' }));
  const rt = json(call('GET', '/api/v1/retailers', staff, { query: { limit: retailers }, name: 'setup retailers' }));
  const pr = json(call('GET', '/api/v1/products', staff, { query: { limit: products }, name: 'setup products' }));
  if (!wh || !wh.items.length || !rt || !rt.items.length || !pr || !pr.items.length) {
    throw new Error(`tenant ${staff.tenant} has no warehouse/retailers/products: seed it first (README)`);
  }
  const catalogue = [];
  for (const p of pr.items) {
    const detail = json(call('GET', `/api/v1/products/${p.id}`, staff, { name: 'setup product detail' }));
    const units = (detail && detail.units ? detail.units : []).filter((u) => u.status === 'ACTIVE');
    if (units.length) catalogue.push({ productId: p.id, units: units.map((u) => ({ id: u.id, factor: u.factorToBase, isBase: u.isBase })) });
  }
  return {
    warehouseId: wh.items[0].id,
    retailers: rt.items.filter((r) => r.status === 'ACTIVE').map((r) => ({ id: r.id, routeId: r.routeId })),
    catalogue,
  };
}

export function discoverAll(owners, slugs) {
  const out = {};
  for (const slug of slugs) out[slug] = discover(owners[slug]);
  return out;
}

/** Receives `quantity` units (in each product's first unit) so long runs do not end in STOCK_INSUFFICIENT. */
export function restock(staff, fx, quantity) {
  const lines = fx.catalogue.map((p) => ({ productId: p.productId, unitId: p.units[0].id, quantity }));
  call('POST', '/api/v1/stock/receipts', staff, {
    body: { warehouseId: fx.warehouseId, supplierRef: 'loadtest-restock', lines },
    idempotent: uuid(),
    name: 'setup restock',
  });
}
