import type {
  StockAdjustment,
  StockBalance,
  StockCount,
  StockMovement,
  StockReceipt,
} from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { http, HttpResponse } from 'msw';
import { product } from './fixtures';

/** The signed-in user of `signInWith` (see `meFixture`). */
export const ME_ID = '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f60';
export const OTHER_ID = '0193e0a2-7c41-7d1e-9f5a-1b2c3d4e5f61';

export const balance = (overrides: Partial<StockBalance> = {}): StockBalance => ({
  warehouseId: 'wh-1',
  productId: 'prod-1',
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  onHandBase: 130,
  reservedBase: 24,
  availableBase: 106,
  ...overrides,
});

export const movement = (overrides: Partial<StockMovement> = {}): StockMovement => ({
  id: 'mov-1',
  createdAt: '2026-12-10T09:00:00Z',
  warehouseId: 'wh-1',
  productId: 'prod-1',
  type: 'RECEIPT',
  quantityBase: 48,
  onHandDelta: 48,
  reservedDelta: 0,
  refType: 'STOCK_RECEIPT',
  refId: '0193e0a2-0000-7000-8000-00000000aaaa',
  reason: null,
  actor: ME_ID,
  ...overrides,
});

export const adjustment = (overrides: Partial<StockAdjustment> = {}): StockAdjustment => ({
  id: 'adj-1',
  warehouseId: 'wh-1',
  productId: 'prod-1',
  direction: 'OUT',
  quantityBase: 12,
  reason: 'DAMAGED',
  note: 'Pallet dropped',
  systemQty: null,
  countedQty: null,
  status: 'PENDING',
  selfApproved: false,
  requestedBy: OTHER_ID,
  decidedBy: null,
  decidedAt: null,
  createdAt: '2026-12-11T09:00:00Z',
  version: 1,
  ...overrides,
});

export const stockCount = (overrides: Partial<StockCount> = {}): StockCount => ({
  id: 'cnt-1',
  countNo: 'CNT-0001',
  warehouseId: 'wh-1',
  status: 'DRAFT',
  note: null,
  submittedAt: null,
  closedAt: null,
  countedBy: ME_ID,
  createdAt: '2026-12-12T09:00:00Z',
  version: 1,
  lines: [],
  ...overrides,
});

export const receipt = (overrides: Partial<StockReceipt> = {}): StockReceipt => ({
  receiptId: '0193e0a2-0000-7000-8000-00000000bbbb',
  warehouseId: 'wh-1',
  supplierRef: null,
  receivedAt: '2026-12-13T09:00:00Z',
  lines: [{ productId: 'prod-1', unitId: 'unit-2', quantity: 2, quantityBase: 48 }],
  ...overrides,
});

/** `GET /products/:id` for the given products (default: the cola with PCS and CASE = 24). */
export const productHandlers = (products = [product()]) => [
  http.get(api('/products/:id'), ({ params }) => {
    const found = products.find((candidate) => candidate.id === params.id);
    return found
      ? HttpResponse.json(found)
      : HttpResponse.json({ status: 404, code: 'NOT_FOUND', title: 'NOT_FOUND' }, { status: 404 });
  }),
];
