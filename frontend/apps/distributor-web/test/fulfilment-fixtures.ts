import type {
  PickTask,
  PickTaskLine,
  PickTaskSummary,
  Trip,
  TripDelivery,
  TripSummary,
  User,
} from '@distributor/api-client';
import { PickTaskStatus } from '@distributor/api-client';

export const pickLine = (overrides: Partial<PickTaskLine> = {}): PickTaskLine => ({
  id: 'pl-1',
  orderLineId: 'line-1',
  productId: 'prod-1',
  sku: 'COLA-250',
  productName: 'Cola 250 ml',
  baseUnit: 'PCS',
  isFree: false,
  quantityToPickBase: 48,
  quantityPickedBase: null,
  shortReason: null,
  ...overrides,
});

/** The list shape of a task (no lines). */
export const pickSummary = (overrides: Partial<PickTaskSummary> = {}): PickTaskSummary => ({
  id: 'pt-1',
  orderId: 'ord-1',
  orderNo: 'SO-000123',
  warehouseId: 'wh-1',
  routeId: 'route-1',
  routeName: 'Mirpur',
  retailerName: 'Rahman General Store',
  assigneeId: null,
  status: PickTaskStatus.PENDING,
  lineCount: 2,
  linesRecorded: 0,
  startedAt: null,
  completedAt: null,
  putAwayAt: null,
  version: 1,
  ...overrides,
});

export const pickTask = (overrides: Partial<PickTask> = {}): PickTask => ({
  ...pickSummary(),
  lines: [
    pickLine(),
    pickLine({
      id: 'pl-2',
      orderLineId: 'line-2',
      productId: 'prod-2',
      sku: 'WATER-1L',
      productName: 'Water 1 l',
      quantityToPickBase: 12,
    }),
  ],
  ...overrides,
});

export const staffUser = (id: string, displayName: string): User => ({
  id,
  displayName,
  email: `${id}@example.com`,
  loginMethod: 'EMAIL_PASSWORD',
  status: 'ACTIVE',
  roles: ['WAREHOUSE_STAFF'],
  createdAt: '2026-12-01T08:00:00Z',
  version: 1,
});

export const tripSummary = (overrides: Partial<TripSummary> = {}): TripSummary => ({
  id: 'trip-1',
  tripNo: 'TR-000045',
  routeId: 'route-1',
  routeName: 'Mirpur',
  warehouseId: 'wh-1',
  driverId: 'driver-1',
  driverName: 'Karim Hossain',
  vehicleNote: 'Pickup DHK-11-2233',
  tripDate: '2026-12-16',
  status: 'PLANNED',
  stopCount: 2,
  dispatchedAt: null,
  returnedAt: null,
  closedAt: null,
  version: 2,
  ...overrides,
});

export const tripDelivery = (overrides: Partial<TripDelivery> = {}): TripDelivery => ({
  id: 'del-1',
  orderId: 'ord-1',
  orderNo: 'SO-000123',
  orderStatus: 'PACKED',
  stopSequence: 1,
  attemptNo: 1,
  status: 'PENDING',
  retailer: {
    id: 'ret-1',
    name: 'Rahman General Store',
    phone: '+8801711000000',
    addressLine1: '12 Main Road',
    addressLine2: null,
    city: 'Dhaka',
    region: null,
    postalCode: '1216',
  },
  lines: [
    {
      orderLineId: 'line-1',
      productId: 'prod-1',
      sku: 'COLA-250',
      productName: 'Cola 250 ml',
      baseUnit: 'PCS',
      isFree: false,
      quantityBase: 48,
    },
    {
      orderLineId: 'line-2',
      productId: 'prod-1',
      sku: 'COLA-250',
      productName: 'Cola 250 ml',
      baseUnit: 'PCS',
      isFree: true,
      quantityBase: 2,
    },
  ],
  ...overrides,
});

export const trip = (overrides: Partial<Trip> = {}): Trip => ({
  ...tripSummary(),
  deliveries: [
    tripDelivery(),
    tripDelivery({
      id: 'del-2',
      orderId: 'ord-2',
      orderNo: 'SO-000124',
      stopSequence: 2,
      retailer: {
        id: 'ret-2',
        name: 'Cash Mart',
        phone: null,
        addressLine1: null,
        addressLine2: null,
        city: null,
        region: null,
        postalCode: null,
      },
      lines: [],
    }),
  ],
  ...overrides,
});
