import type {
  Order,
  OrderLine,
  OrderSummary,
  ReceivableBalance,
  ReceivableEntry,
} from '@distributor/api-client';

export const money = (amountMinor: number, currency = 'BDT') => ({ amountMinor, currency });

export const orderLine = (overrides: Partial<OrderLine> = {}): OrderLine => ({
  id: 'line-1',
  lineNo: 1,
  productId: 'prod-1',
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  unitId: 'unit-2',
  unitName: 'CASE',
  quantity: 11,
  quantityBase: 264,
  unitPrice: money(120000),
  grossAmount: money(1320000),
  discountRule: null,
  ruleDiscount: money(0),
  manualDiscountBps: 0,
  manualDiscount: money(0),
  netAmount: money(1320000),
  taxCategory: 'STANDARD',
  taxRateBps: 1500,
  taxAmount: money(198000),
  isFree: false,
  parentLineId: null,
  ...overrides,
});

export const orderSummary = (overrides: Partial<OrderSummary> = {}): OrderSummary => ({
  id: 'ord-1',
  orderNo: 'SO-000123',
  status: 'ACCEPTED',
  source: 'STAFF',
  retailer: { id: 'ret-1', code: 'RT-0001', name: 'Rahman General Store' },
  warehouseId: 'wh-1',
  routeId: 'route-1',
  priceListId: 'pl-1',
  grossTotal: money(1320000),
  discountTotal: money(0),
  taxTotal: money(198000),
  total: money(1320000),
  pricesIncludeTax: false,
  holdReasons: [],
  statusReason: null,
  note: null,
  requestedDeliveryDate: null,
  submittedAt: '2026-12-15T09:32:10Z',
  acceptedAt: '2026-12-15T09:32:11Z',
  closedAt: null,
  approvedBy: null,
  allowedActions: ['cancel'],
  createdBy: 'user-other',
  createdAt: '2026-12-15T09:30:00Z',
  updatedAt: '2026-12-15T09:32:11Z',
  version: 3,
  ...overrides,
});

export const order = (overrides: Partial<Order> = {}): Order => ({
  ...orderSummary(),
  lines: [orderLine()],
  warnings: [],
  ...overrides,
});

export const creditHold = {
  reason: 'CREDIT_LIMIT',
  detail: 'Balance plus open orders plus this order exceeds the credit limit by 1,781.44 BDT.',
  data: {
    creditLimit: money(5000000),
    currentBalance: money(3950000),
    openOrdersValue: money(400000),
    orderValue: money(828144),
    excess: money(178144),
  },
} as const;

export const stockProblem = (
  shorts: { index: number; productId: string; requestedBase: number; availableBase: number }[],
) => ({
  title: 'Not enough stock',
  detail: 'Some lines cannot be reserved.',
  errors: shorts.map((short) => ({
    pointer: `/lines/${short.index}`,
    code: 'STOCK_INSUFFICIENT',
    detail: 'Short.',
    data: {
      productId: short.productId,
      requestedBase: short.requestedBase,
      availableBase: short.availableBase,
    },
  })),
});

export const balance = (overrides: Partial<ReceivableBalance> = {}): ReceivableBalance => ({
  retailerId: 'ret-1',
  retailerCode: 'RT-0001',
  retailerName: 'Rahman General Store',
  routeId: 'route-1',
  balance: money(3950000),
  openOrdersValue: money(400000),
  creditLimit: money(5000000),
  availableCredit: money(650000),
  lastPaymentAt: '2026-12-10T10:00:00Z',
  ...overrides,
});

export const entry = (overrides: Partial<ReceivableEntry> = {}): ReceivableEntry => ({
  id: 'entry-1',
  postedAt: '2026-12-01T08:00:00Z',
  retailerId: 'ret-1',
  type: 'OPENING_BALANCE',
  amount: money(3000000),
  documentNo: null,
  refType: null,
  refId: null,
  effectiveDate: '2026-11-30',
  reason: null,
  actorType: 'USER',
  actorId: 'user-1',
  actorLabel: 'Rahim Uddin',
  approvedBy: null,
  ...overrides,
});
