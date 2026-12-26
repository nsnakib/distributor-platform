import type {
  Delivery,
  DeliveryInvoice,
  DeliverySyncResponse,
  DeliverySyncResult,
  Trip,
  TripDelivery,
  TripLine,
} from '@distributor/api-client';

export const colaLine = (overrides: Partial<TripLine> = {}): TripLine => ({
  orderLineId: 'line-1',
  productId: 'prod-1',
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  baseUnit: 'PCS',
  isFree: false,
  quantityBase: 48,
  ...overrides,
});

export const freeColaLine = (overrides: Partial<TripLine> = {}): TripLine =>
  colaLine({ orderLineId: 'line-2', isFree: true, quantityBase: 4, ...overrides });

export const stop = (overrides: Partial<TripDelivery> = {}): TripDelivery => ({
  id: 'del-1',
  orderId: 'ord-1',
  orderNo: 'SO-000123',
  orderStatus: 'DISPATCHED',
  stopSequence: 1,
  attemptNo: 1,
  status: 'PENDING',
  retailer: {
    id: 'ret-1',
    name: 'Rahman General Store',
    phone: '+880 1711 000000',
    addressLine1: '12 Main Road',
    addressLine2: null,
    city: 'Dhaka',
    region: null,
    postalCode: '1216',
  },
  lines: [colaLine(), freeColaLine()],
  ...overrides,
});

export const dispatchedTrip = (overrides: Partial<Trip> = {}): Trip => ({
  id: 'trip-1',
  tripNo: 'TR-000045',
  routeId: 'route-1',
  routeName: 'Mirpur',
  warehouseId: 'wh-1',
  driverId: 'driver-1',
  driverName: 'Karim Hossain',
  vehicleNote: 'Pickup DHK-11-2233',
  tripDate: '2026-12-16',
  status: 'DISPATCHED',
  stopCount: 2,
  dispatchedAt: '2026-12-16T03:15:00Z',
  returnedAt: null,
  closedAt: null,
  version: 3,
  deliveries: [
    stop(),
    stop({
      id: 'del-2',
      orderId: 'ord-2',
      orderNo: 'SO-000124',
      stopSequence: 2,
      retailer: {
        id: 'ret-2',
        name: 'Cash Mart',
        phone: null,
        addressLine1: '4 Lake Road',
        addressLine2: null,
        city: 'Dhaka',
        region: null,
        postalCode: null,
      },
      lines: [colaLine({ orderLineId: 'line-3', quantityBase: 12 })],
    }),
  ],
  ...overrides,
});

export const invoice = (overrides: Partial<DeliveryInvoice> = {}): DeliveryInvoice => ({
  invoiceNo: 'INV-000501',
  entryId: 'entry-1',
  amount: { amountMinor: 125000, currency: 'BDT' },
  ...overrides,
});

/** A delivery as the server settles it (free line corrected after a shortage). */
export const serverDelivery = (overrides: Partial<Delivery> = {}): Delivery => ({
  id: 'del-1',
  tripId: 'trip-1',
  tripNo: 'TR-000045',
  tripStatus: 'DISPATCHED',
  driverId: 'driver-1',
  orderId: 'ord-1',
  orderNo: 'SO-000123',
  orderStatus: 'PARTIALLY_DELIVERED',
  attemptNo: 1,
  stopSequence: 1,
  status: 'PARTIALLY_DELIVERED',
  failureReason: null,
  currency: 'BDT',
  invoice: invoice(),
  occurredAt: '2026-12-16T05:02:11Z',
  receivedAt: '2026-12-16T05:03:00Z',
  recipientName: null,
  retailer: stop().retailer,
  version: 3,
  lines: [
    {
      orderLineId: 'line-1',
      productId: 'prod-1',
      sku: 'COLA-250',
      productName: 'Cola 250 ml',
      baseUnit: 'PCS',
      isFree: false,
      parentLineId: null,
      orderedBase: 48,
      lineTotalMinor: 120000,
      dispatchedBase: 48,
      deliveredBase: 36,
      undeliveredBase: 12,
      undeliveredReason: 'SHORT',
      returnedBase: null,
    },
    {
      orderLineId: 'line-2',
      productId: 'prod-1',
      sku: 'COLA-250',
      productName: 'Cola 250 ml',
      baseUnit: 'PCS',
      isFree: true,
      parentLineId: 'line-1',
      orderedBase: 4,
      lineTotalMinor: 0,
      dispatchedBase: 4,
      deliveredBase: 3,
      undeliveredBase: 1,
      undeliveredReason: 'SHORT',
      returnedBase: null,
    },
  ],
  ...overrides,
});

export const applied = (
  idempotencyKey: string,
  delivery: {
    id: string;
    status: 'DELIVERED' | 'PARTIALLY_DELIVERED' | 'FAILED';
    version?: number;
  },
  extra: Partial<DeliverySyncResult> = {},
): DeliverySyncResult => ({
  idempotencyKey,
  outcome: 'APPLIED',
  httpStatus: 200,
  delivery: { id: delivery.id, status: delivery.status, version: delivery.version ?? 2 },
  ...extra,
});

export const rejected = (
  idempotencyKey: string,
  code: string,
  title: string,
  serverState: DeliverySyncResult['serverState'],
): DeliverySyncResult => ({
  idempotencyKey,
  outcome: 'REJECTED',
  httpStatus: 409,
  problem: { type: 'about:blank', title, status: 409, code, requestId: 'req-1' },
  ...(serverState ? { serverState } : {}),
});

export const syncResponse = (results: DeliverySyncResult[]): DeliverySyncResponse => ({
  receivedAt: '2026-12-16T05:45:12Z',
  results,
});
