import { authSession } from '@distributor/api-client';
import type {
  Money,
  Notification,
  PortalAccount,
  PortalCart,
  PortalCartLine,
  PortalCategory,
  PortalInvoice,
  PortalOrder,
  PortalOrderDetail,
  PortalOrderLine,
  PortalOrderSummary,
  PortalPayment,
  PortalProduct,
  PortalReturn,
} from '@distributor/api-client';
import { portalMeFixture, sessionFixture, sessionUser } from '@distributor/api-client/testing';

export const portalMe = portalMeFixture;

export const bdt = (amountMinor: number): Money => ({ amountMinor, currency: 'BDT' });

/** A retailer user with a live session, as after OTP sign-in. */
export const signIn = (displayName = 'Rahman Store'): void => {
  authSession.reset();
  authSession.setSession(
    sessionFixture({
      user: sessionUser({ displayName, userType: 'RETAILER', roles: ['RETAILER_USER'] }),
    }),
  );
};

const ids = {
  cola: '0193e0c0-0000-7000-8000-0000000000a1',
  colaPiece: '0193e0c0-0000-7000-8000-0000000000b1',
  colaCase: '0193e0c0-0000-7000-8000-0000000000b2',
  juice: '0193e0c0-0000-7000-8000-0000000000a2',
  juicePiece: '0193e0c0-0000-7000-8000-0000000000b3',
  beverages: '0193e0c0-0000-7000-8000-0000000000c1',
  snacks: '0193e0c0-0000-7000-8000-0000000000c2',
  order: '0193e0c0-0000-7000-8000-000000000101',
};
export const ID = ids;

export const emptyCart = (overrides: Partial<PortalCart> = {}): PortalCart => ({
  id: null,
  version: 0,
  itemCount: 0,
  currency: 'BDT',
  pricesIncludeTax: true,
  lines: [],
  freeLines: [],
  totals: { gross: bdt(0), discount: bdt(0), tax: bdt(0), total: bdt(0) },
  unavailable: [],
  ...overrides,
});

export const cartLine = (overrides: Partial<PortalCartLine> = {}): PortalCartLine => ({
  productId: ids.cola,
  unitId: ids.colaPiece,
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  unitName: 'Piece',
  quantity: 2,
  unitPrice: bdt(2500),
  grossAmount: bdt(5000),
  scheme: null,
  discount: bdt(0),
  netAmount: bdt(5000),
  taxAmount: bdt(0),
  lineTotal: bdt(5000),
  availability: 'IN_STOCK',
  ...overrides,
});

export const cartWith = (
  lines: PortalCartLine[],
  overrides: Partial<PortalCart> = {},
): PortalCart => {
  const total = lines.reduce((sum, line) => sum + line.lineTotal.amountMinor, 0);
  return emptyCart({
    id: '0193e0c0-0000-7000-8000-0000000000d1',
    version: 3,
    itemCount: lines.length,
    lines,
    totals: { gross: bdt(total), discount: bdt(0), tax: bdt(0), total: bdt(total) },
    ...overrides,
  });
};

export const cola = (overrides: Partial<PortalProduct> = {}): PortalProduct => ({
  id: ids.cola,
  sku: 'COLA-250',
  name: 'Cola 250 ml',
  barcode: null,
  categoryId: ids.beverages,
  categoryName: 'Beverages',
  baseUnit: 'Piece',
  availability: 'IN_STOCK',
  units: [
    { id: ids.colaPiece, unitName: 'Piece', factorToBase: 1, isBase: true, price: bdt(2500) },
    { id: ids.colaCase, unitName: 'Case', factorToBase: 24, isBase: false, price: bdt(54000) },
  ],
  schemes: [],
  ...overrides,
});

export const juice = (overrides: Partial<PortalProduct> = {}): PortalProduct => ({
  id: ids.juice,
  sku: 'JUICE-1L',
  name: 'Mango Juice 1 L',
  barcode: null,
  categoryId: ids.beverages,
  categoryName: 'Beverages',
  baseUnit: 'Piece',
  availability: 'LOW',
  units: [
    { id: ids.juicePiece, unitName: 'Piece', factorToBase: 1, isBase: true, price: bdt(12000) },
  ],
  schemes: [
    {
      id: '0193e0c0-0000-7000-8000-0000000000e1',
      name: 'Mango promo',
      type: 'BUY_X_GET_Y',
      percentBps: null,
      flatAmountPerUnit: null,
      buyQtyBase: 10,
      freeQtyBase: 1,
      minQtyBase: 10,
      validTo: null,
    },
  ],
  ...overrides,
});

export const categories = (): PortalCategory[] => [
  {
    id: ids.beverages,
    code: 'BEV',
    name: 'Beverages',
    children: [
      {
        id: '0193e0c0-0000-7000-8000-0000000000c3',
        code: 'BEV-SOFT',
        name: 'Soft drinks',
        children: [],
      },
    ],
  },
  { id: ids.snacks, code: 'SNK', name: 'Snacks', children: [] },
];

export const orderLine = (overrides: Partial<PortalOrderLine> = {}): PortalOrderLine => ({
  id: '0193e0c0-0000-7000-8000-0000000000f1',
  lineNo: 1,
  productId: ids.cola,
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  unitId: ids.colaPiece,
  unitName: 'Piece',
  quantity: 24,
  quantityBase: 24,
  unitPrice: bdt(2500),
  grossAmount: bdt(60000),
  discountRule: null,
  ruleDiscount: bdt(0),
  netAmount: bdt(60000),
  taxCategory: 'STANDARD',
  taxRateBps: 0,
  taxAmount: bdt(0),
  isFree: false,
  parentLineId: null,
  ...overrides,
});

export const orderSummary = (overrides: Partial<PortalOrderSummary> = {}): PortalOrderSummary => ({
  id: '0193e0c0-0000-7000-8000-000000000101',
  orderNo: 'SO-000101',
  status: 'SUBMITTED',
  displayStatus: 'SUBMITTED',
  source: 'PORTAL',
  grossTotal: bdt(60000),
  discountTotal: bdt(0),
  taxTotal: bdt(0),
  total: bdt(60000),
  pricesIncludeTax: true,
  statusReason: null,
  note: null,
  requestedDeliveryDate: null,
  submittedAt: '2026-12-20T09:00:00Z',
  acceptedAt: null,
  closedAt: null,
  allowedActions: ['cancel'],
  createdAt: '2026-12-20T09:00:00Z',
  updatedAt: '2026-12-20T09:00:00Z',
  version: 1,
  ...overrides,
});

export const placedOrder = (overrides: Partial<PortalOrder> = {}): PortalOrder => ({
  ...orderSummary(),
  lines: [orderLine()],
  warnings: [],
  ...overrides,
});

export const orderDetail = (overrides: Partial<PortalOrderDetail> = {}): PortalOrderDetail => ({
  ...placedOrder(),
  timeline: [{ at: '2026-12-20T09:00:00Z', status: 'SUBMITTED', displayStatus: 'SUBMITTED' }],
  ...overrides,
});

export const accountFixture = (overrides: Partial<PortalAccount> = {}): PortalAccount => ({
  balance: bdt(125000),
  creditLimit: bdt(500000),
  availableCredit: bdt(375000),
  lastPaymentAt: '2026-12-10T10:00:00Z',
  recentEntries: [],
  ...overrides,
});

export const invoiceFixture = (overrides: Partial<PortalInvoice> = {}): PortalInvoice => ({
  id: '0193e0c0-0000-7000-8000-000000000201',
  invoiceNo: 'INV-000201',
  amount: bdt(60000),
  effectiveDate: '2026-12-18',
  postedAt: '2026-12-18T10:00:00Z',
  orderId: '0193e0c0-0000-7000-8000-000000000101',
  orderNo: 'SO-000101',
  ...overrides,
});

export const paymentFixture = (overrides: Partial<PortalPayment> = {}): PortalPayment => ({
  id: '0193e0c0-0000-7000-8000-000000000301',
  paymentNo: 'PAY-000301',
  source: 'PORTAL',
  status: 'PENDING_VERIFICATION',
  amount: bdt(50000),
  method: 'BANK_TRANSFER',
  reference: 'TRX-778899',
  paidOn: '2026-12-19',
  rejectionReason: null,
  createdAt: '2026-12-19T12:00:00Z',
  version: 1,
  ...overrides,
});

export const returnFixture = (overrides: Partial<PortalReturn> = {}): PortalReturn => ({
  id: '0193e0c0-0000-7000-8000-000000000401',
  returnNo: 'RET-000401',
  status: 'REQUESTED',
  source: 'PORTAL',
  orderId: '0193e0c0-0000-7000-8000-000000000101',
  orderNo: 'SO-000101',
  reason: 'Damaged',
  requestedAt: '2026-12-21T08:00:00Z',
  rejectionReason: null,
  receivedAt: null,
  currency: 'BDT',
  creditNote: null,
  version: 1,
  lines: [
    {
      id: '0193e0c0-0000-7000-8000-000000000402',
      orderLineId: '0193e0c0-0000-7000-8000-0000000000f1',
      productId: ids.cola,
      sku: 'COLA-250',
      productName: 'Cola 250 ml',
      baseUnit: 'Piece',
      quantityBase: 2,
      condition: 'DAMAGED',
      unitCreditMinor: 2500,
      lineCreditMinor: 5000,
    },
  ],
  ...overrides,
});

export const notificationFixture = (overrides: Partial<Notification> = {}): Notification => ({
  id: '0193e0c0-0000-7000-8000-000000000501',
  templateKey: 'ORDER_DISPATCHED',
  title: 'Order on its way',
  body: 'Your order SO-000101 is on its way.',
  payload: {},
  readAt: null,
  createdAt: '2026-12-21T07:00:00Z',
  ...overrides,
});

export const page = <T>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor });
