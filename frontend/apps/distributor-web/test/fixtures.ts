import type {
  Category,
  ImportJob,
  PriceList,
  Product,
  Retailer,
  Route,
  TaxRate,
  TenantSettings,
  Warehouse,
} from '@distributor/api-client';
import { authSession } from '@distributor/api-client';
import { api, meFixture, sessionFixture } from '@distributor/api-client/testing';
import { http, HttpResponse } from 'msw';
import { server } from './setup';

const stamp = { createdAt: '2026-12-01T08:00:00Z', updatedAt: '2026-12-02T08:00:00Z' } as const;

export const page = <T>(items: T[], nextCursor: string | null = null) => ({ items, nextCursor });

export const category = (overrides: Partial<Category> = {}): Category => ({
  id: 'cat-1',
  code: 'BEV',
  name: 'Beverages',
  parentId: null,
  level: 1,
  sortOrder: 0,
  status: 'ACTIVE',
  ...stamp,
  version: 1,
  ...overrides,
});

export const taxRate = (overrides: Partial<TaxRate> = {}): TaxRate => ({
  id: 'tax-1',
  categoryCode: 'STANDARD',
  name: 'Standard VAT',
  rateBps: 1500,
  validFrom: '2026-01-01',
  status: 'ACTIVE',
  ...stamp,
  version: 1,
  ...overrides,
});

export const product = (overrides: Partial<Product> = {}): Product => ({
  id: 'prod-1',
  sku: 'COLA-250',
  name: 'Cola 250 ml',
  barcode: '8901234567890',
  categoryId: 'cat-1',
  baseUnit: 'PCS',
  taxCategory: 'STANDARD',
  status: 'ACTIVE',
  units: [
    {
      id: 'unit-1',
      productId: 'prod-1',
      unitName: 'PCS',
      factorToBase: 1,
      isBase: true,
      barcode: null,
      status: 'ACTIVE',
      ...stamp,
      version: 1,
    },
    {
      id: 'unit-2',
      productId: 'prod-1',
      unitName: 'CASE',
      factorToBase: 24,
      isBase: false,
      barcode: null,
      status: 'ACTIVE',
      ...stamp,
      version: 1,
    },
  ],
  ...stamp,
  version: 3,
  ...overrides,
});

export const warehouse = (overrides: Partial<Warehouse> = {}): Warehouse => ({
  id: 'wh-1',
  code: 'DHK',
  name: 'Dhaka Central',
  addressLine1: null,
  addressLine2: null,
  city: null,
  regionName: null,
  postalCode: null,
  countryCode: 'BD',
  timeZone: 'Asia/Dhaka',
  status: 'ACTIVE',
  ...stamp,
  version: 1,
  ...overrides,
});

export const route = (overrides: Partial<Route> = {}): Route => ({
  id: 'route-1',
  code: 'R-01',
  name: 'Mirpur',
  warehouseId: 'wh-1',
  visitWeekdays: [1, 4],
  status: 'ACTIVE',
  ...stamp,
  version: 1,
  ...overrides,
});

export const priceList = (overrides: Partial<PriceList> = {}): PriceList => ({
  id: 'pl-1',
  code: 'RETAIL',
  name: 'Retail',
  currency: 'BDT',
  isDefault: true,
  status: 'ACTIVE',
  ...stamp,
  version: 1,
  ...overrides,
});

export const retailer = (overrides: Partial<Retailer> = {}): Retailer => ({
  id: 'ret-1',
  code: 'RT-0001',
  name: 'Rahman General Store',
  ownerName: 'A. Rahman',
  phone: '01711-000000',
  addressLine1: null,
  addressLine2: null,
  city: null,
  regionName: null,
  postalCode: null,
  countryCode: 'BD',
  routeId: 'route-1',
  currency: 'BDT',
  priceListId: null,
  creditLimitMinor: 500000,
  status: 'ACTIVE',
  ...stamp,
  version: 2,
  ...overrides,
});

export const tenantSettings = (overrides: Partial<TenantSettings> = {}): TenantSettings => ({
  name: 'Demo Distribution',
  countryCode: 'BD',
  timeZone: 'Asia/Dhaka',
  currency: 'BDT',
  goLiveDate: null,
  manualDiscountCapBps: 500,
  pricesIncludeTax: false,
  portalShowBalance: false,
  smsOnDispatch: false,
  creditCheckEnabled: true,
  returnWindowDays: 7,
  smsDailyCap: 200,
  orderNoPrefix: 'ORD',
  invoiceNoPrefix: 'INV',
  creditNoteNoPrefix: 'CN',
  fiscalYearStartMonth: 7,
  defaultPriceListId: null,
  version: 4,
  ...overrides,
});

export const importJob = (overrides: Partial<ImportJob> = {}): ImportJob => ({
  id: 'imp-1',
  type: 'PRODUCTS',
  status: 'QUEUED',
  fileName: 'products.csv',
  rowsTotal: 120,
  rowsProcessed: 0,
  rowsFailed: 0,
  errorReportUrl: null,
  createdAt: '2026-12-10T09:00:00Z',
  completedAt: null,
  ...overrides,
});

/** Sign in as a staff user holding exactly `permissions`; empty lookups for the lists screens use. */
export const signInWith = (permissions: string[], roles: string[] = ['OWNER']) => {
  authSession.setSession(sessionFixture());
  server.use(
    http.get(api('/me'), () =>
      HttpResponse.json(meFixture({ permissions, roles: roles as never })),
    ),
  );
};

/** Handlers for the reference lists forms load (categories, tax rates, warehouses, ...). */
export const lookups = (
  data: {
    categories?: Category[];
    taxRates?: TaxRate[];
    warehouses?: Warehouse[];
    routes?: Route[];
    priceLists?: PriceList[];
  } = {},
) => [
  http.get(api('/categories'), () => HttpResponse.json(page(data.categories ?? [category()]))),
  http.get(api('/tax-rates'), () => HttpResponse.json(page(data.taxRates ?? [taxRate()]))),
  http.get(api('/warehouses'), () => HttpResponse.json(page(data.warehouses ?? [warehouse()]))),
  http.get(api('/routes'), () => HttpResponse.json(page(data.routes ?? [route()]))),
  http.get(api('/price-lists'), () => HttpResponse.json(page(data.priceLists ?? [priceList()]))),
];
