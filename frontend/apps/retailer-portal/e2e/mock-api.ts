import type { BrowserContext, Route } from '@playwright/test';

export const BASE = 'http://demo.shop.localhost:4175';

const money = (amountMinor: number) => ({ amountMinor, currency: 'BDT' });

const COLA = {
  id: 'p-cola',
  sku: 'COLA-250',
  name: 'Cola 250 ml',
  barcode: null,
  categoryId: 'c-bev',
  categoryName: 'Beverages',
  baseUnit: 'Piece',
  availability: 'IN_STOCK',
  units: [
    { id: 'u-cola-piece', unitName: 'Piece', factorToBase: 1, isBase: true, price: money(2500) },
  ],
  schemes: [],
};
const JUICE = {
  id: 'p-juice',
  sku: 'JUICE-1L',
  name: 'Mango Juice 1 L',
  barcode: null,
  categoryId: 'c-bev',
  categoryName: 'Beverages',
  baseUnit: 'Piece',
  availability: 'LOW',
  units: [
    { id: 'u-juice-piece', unitName: 'Piece', factorToBase: 1, isBase: true, price: money(12000) },
  ],
  schemes: [
    {
      id: 's-1',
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
};
const PRODUCTS = [COLA, JUICE];

interface CartItem {
  productId: string;
  unitId: string;
  quantity: number;
}

export interface MockApi {
  /** API calls nobody mocked: a journey must not make any. */
  unhandled: string[];
  /** Catalogue searches seen, e.g. `cola`. */
  searches: string[];
  /** Idempotency keys of the order placements. */
  placeKeys: string[];
  /** Number of API requests made (all paths). */
  requests: number;
}

const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    headers,
    body: JSON.stringify(body),
  });

const problem = (route: Route, status: number, code: string, title: string) =>
  route.fulfill({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title, status, code, requestId: 'req-e2e' }),
  });

const session = {
  accessToken: 'access-e2e',
  expiresIn: 600,
  user: {
    id: 'ru-1',
    displayName: 'Rahman Store',
    userType: 'RETAILER',
    roles: ['RETAILER_USER'],
  },
};

const portalMe = {
  user: session.user,
  retailer: { id: 'r-1', code: 'R-0001', name: 'Rahman General Store', status: 'ACTIVE' },
  distributor: {
    name: 'Demo Distribution',
    slug: 'demo',
    countryCode: 'BD',
    currency: 'BDT',
    timeZone: 'Asia/Dhaka',
  },
};

/**
 * Stub the portal API. `signedIn: true` answers the silent refresh with a session (a returning
 * visitor); otherwise the refresh is refused and the person signs in with phone and code.
 */
export const mockApi = async (
  context: BrowserContext,
  { signedIn = false }: { signedIn?: boolean } = {},
): Promise<MockApi> => {
  const state: MockApi = { unhandled: [], searches: [], placeKeys: [], requests: 0 };
  let cart: CartItem[] = [];
  let cartVersion = 0;
  let order: Record<string, unknown> | null = null;
  const placed = new Map<string, Record<string, unknown>>();

  // The refresh cookie is HttpOnly and unseen by the page; its CSRF twin is a plain cookie.
  await context.addInitScript(() => {
    document.cookie = '__Host-csrf=csrf-e2e; Path=/; Secure; SameSite=Strict';
  });

  const cartBody = () => {
    const lines = cart.map((item) => {
      const product = PRODUCTS.find((candidate) => candidate.id === item.productId) ?? COLA;
      const unit =
        product.units.find((candidate) => candidate.id === item.unitId) ?? product.units[0];
      const price = unit?.price.amountMinor ?? 0;
      const total = price * item.quantity;
      return {
        productId: product.id,
        unitId: unit?.id,
        sku: product.sku,
        productName: product.name,
        unitName: unit?.unitName,
        quantity: item.quantity,
        unitPrice: money(price),
        grossAmount: money(total),
        scheme: null,
        discount: money(0),
        netAmount: money(total),
        taxAmount: money(0),
        lineTotal: money(total),
        availability: product.availability,
      };
    });
    const total = lines.reduce((sum, line) => sum + line.lineTotal.amountMinor, 0);
    return {
      id: cart.length ? 'cart-1' : null,
      version: cartVersion,
      itemCount: lines.length,
      currency: 'BDT',
      pricesIncludeTax: true,
      lines,
      freeLines: [],
      totals: { gross: money(total), discount: money(0), tax: money(0), total: money(total) },
      unavailable: [],
    };
  };

  await context.route('**/api/v1/**', async (route) => {
    state.requests += 1;
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace('/api/v1', '');
    const method = request.method();

    if (method === 'POST' && path === '/auth/refresh') {
      return signedIn
        ? json(route, session)
        : problem(route, 401, 'AUTH_REFRESH_INVALID', 'Sign in again');
    }
    if (method === 'POST' && path === '/portal/auth/otp/request') {
      return json(
        route,
        {
          challengeId: 'ch-1',
          expiresAt: new Date(Date.now() + 300_000).toISOString(),
          resendAvailableAt: new Date(Date.now() + 60_000).toISOString(),
        },
        202,
      );
    }
    if (method === 'POST' && path === '/portal/auth/otp/verify') return json(route, session);
    if (method === 'GET' && path === '/portal/me') return json(route, portalMe);
    if (method === 'GET' && path === '/portal/notifications') {
      return json(route, { items: [], nextCursor: null });
    }
    if (method === 'GET' && path === '/portal/catalogue/categories') {
      return json(route, {
        items: [{ id: 'c-bev', code: 'BEV', name: 'Beverages', children: [] }],
      });
    }
    if (method === 'GET' && path === '/portal/catalogue') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      if (q) state.searches.push(q);
      const items = PRODUCTS.filter((product) => product.name.toLowerCase().includes(q));
      return json(route, { items, nextCursor: null });
    }
    if (method === 'GET' && path === '/portal/cart') return json(route, cartBody());
    if (method === 'PUT' && path === '/portal/cart') {
      const sent = request.headers()['if-match'];
      if (sent !== `"${cartVersion}"`) {
        return problem(route, 412, 'CART_VERSION_CONFLICT', 'Cart changed');
      }
      cart = (request.postDataJSON() as { items: CartItem[] }).items;
      cartVersion += 1;
      return json(route, cartBody());
    }
    if (method === 'POST' && path === '/portal/orders') {
      state.placeKeys.push(request.headers()['idempotency-key'] ?? '');
      const body = cartBody();
      order = {
        id: 'o-1',
        orderNo: 'SO-000777',
        status: 'SUBMITTED',
        displayStatus: 'SUBMITTED',
        source: 'PORTAL',
        grossTotal: body.totals.gross,
        discountTotal: money(0),
        taxTotal: money(0),
        total: body.totals.total,
        pricesIncludeTax: true,
        statusReason: null,
        note: null,
        requestedDeliveryDate: null,
        submittedAt: '2026-12-22T09:00:00Z',
        acceptedAt: null,
        closedAt: null,
        allowedActions: ['cancel'],
        createdAt: '2026-12-22T09:00:00Z',
        updatedAt: '2026-12-22T09:00:00Z',
        version: 1,
        lines: body.lines.map((line, index) => ({
          id: `ol-${index}`,
          lineNo: index + 1,
          productId: line.productId,
          sku: line.sku,
          productName: line.productName,
          unitId: line.unitId,
          unitName: line.unitName,
          quantity: line.quantity,
          quantityBase: line.quantity,
          unitPrice: line.unitPrice,
          grossAmount: line.grossAmount,
          discountRule: null,
          ruleDiscount: money(0),
          netAmount: line.netAmount,
          taxCategory: 'STANDARD',
          taxRateBps: 0,
          taxAmount: money(0),
          isFree: false,
          parentLineId: null,
        })),
        warnings: [],
      };
      placed.set('o-1', order);
      cart = [];
      cartVersion += 1;
      return json(route, order, 201);
    }
    if (method === 'GET' && path === '/portal/orders') {
      return json(route, { items: order ? [order] : [], nextCursor: null });
    }
    const detail = /^\/portal\/orders\/([^/]+)$/.exec(path);
    if (method === 'GET' && detail) {
      const found = placed.get(detail[1] ?? '');
      if (!found) return problem(route, 404, 'NOT_FOUND', 'Not found');
      return json(route, {
        ...found,
        timeline: [{ at: '2026-12-22T09:00:00Z', status: 'SUBMITTED', displayStatus: 'SUBMITTED' }],
      });
    }
    if (method === 'GET' && path === '/portal/account') {
      return problem(route, 404, 'NOT_FOUND', 'Not found');
    }
    state.unhandled.push(`${method} ${path}`);
    return problem(route, 404, 'NOT_FOUND', 'Not mocked');
  });
  return state;
};
