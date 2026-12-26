import type { BrowserContext, Route } from '@playwright/test';
import { dispatchedTrip, invoice, serverDelivery } from '../test/delivery-fixtures';

export const BASE = 'http://demo.app.localhost:4173';

interface SyncAction {
  idempotencyKey: string;
  sequence: number;
  type: string;
  deliveryId?: string;
  occurredAt: string;
}
export interface SyncBody {
  deviceId: string;
  actions: SyncAction[];
}

/** How the mocked sync endpoint answers. */
export type SyncMode = 'ok' | 'flaky-then-ok' | 'reject-confirm';

export interface MockApi {
  /** While true every API call fails like a dead network (route fulfils would hide offline). */
  down: boolean;
  syncMode: SyncMode;
  syncRequests: SyncBody[];
  /** API calls nobody mocked: a journey must not make any. */
  unhandled: string[];
  tripLoads: number;
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({
    status,
    contentType: 'application/json',
    body: JSON.stringify(body),
  });

const problem = (route: Route, status: number, code: string, title: string) =>
  route.fulfill({
    status,
    contentType: 'application/problem+json',
    body: JSON.stringify({ type: 'about:blank', title, status, code, requestId: 'req-e2e' }),
  });

const me = {
  id: 'driver-1',
  displayName: 'Karim Hossain',
  email: 'karim@example.com',
  userType: 'STAFF',
  loginMethod: 'EMAIL_PASSWORD',
  language: 'en',
  roles: ['DELIVERY_STAFF'],
  permissions: ['trips.read', 'deliveries.perform', 'returns.request', 'payments.collect'],
  tenant: {
    id: 'tenant-1',
    slug: 'demo',
    name: 'Demo Distribution',
    countryCode: 'BD',
    timeZone: 'Asia/Dhaka',
    currency: 'BDT',
    locale: 'en',
  },
  version: 1,
};

/**
 * Stub sign-in the way the app restores a session: a CSRF cookie plus a refresh endpoint that
 * answers with a session, and `/me` with a driver's permissions.
 */
export const mockApi = async (context: BrowserContext): Promise<MockApi> => {
  const state: MockApi = {
    down: false,
    syncMode: 'ok',
    syncRequests: [],
    unhandled: [],
    tripLoads: 0,
  };
  // The refresh cookie is HttpOnly and unseen by the page; its CSRF twin is a plain cookie.
  await context.addInitScript(() => {
    document.cookie = '__Host-csrf=csrf-e2e; Path=/; Secure; SameSite=Strict';
  });

  await context.route('**/api/v1/**', async (route) => {
    if (state.down) return route.abort('internetdisconnected');
    const request = route.request();
    const { pathname } = new URL(request.url());
    const path = pathname.replace('/api/v1', '');
    const method = request.method();

    if (method === 'POST' && path === '/auth/refresh') {
      return json(route, {
        accessToken: 'access-e2e',
        expiresIn: 600,
        user: {
          id: 'driver-1',
          displayName: 'Karim Hossain',
          userType: 'STAFF',
          roles: ['DELIVERY_STAFF'],
        },
      });
    }
    if (method === 'GET' && path === '/me') return json(route, me);
    if (method === 'GET' && path === '/delivery-trips') {
      return json(route, {
        items: [{ ...dispatchedTrip(), deliveries: undefined }],
        nextCursor: null,
      });
    }
    if (method === 'GET' && path === '/delivery-trips/trip-1') {
      state.tripLoads += 1;
      return json(route, dispatchedTrip());
    }
    if (method === 'GET' && path === '/deliveries/del-1') {
      return json(route, serverDelivery());
    }
    if (method === 'POST' && path === '/deliveries/sync') {
      const body = request.postDataJSON() as SyncBody;
      state.syncRequests.push(body);
      if (state.syncMode === 'flaky-then-ok' && state.syncRequests.length === 1) {
        return problem(route, 503, 'SERVICE_UNAVAILABLE', 'Service unavailable');
      }
      const results = body.actions.map((action) => {
        if (state.syncMode === 'reject-confirm' && action.type === 'CONFIRM') {
          return {
            idempotencyKey: action.idempotencyKey,
            outcome: 'REJECTED',
            httpStatus: 409,
            problem: {
              type: 'about:blank',
              title: 'Delivery already resolved',
              status: 409,
              code: 'DELIVERY_INVALID_TRANSITION',
              requestId: 'req-e2e',
            },
            serverState: { id: action.deliveryId, status: 'DELIVERED', tripId: 'trip-1' },
          };
        }
        const confirm = action.type === 'CONFIRM';
        return {
          idempotencyKey: action.idempotencyKey,
          outcome: 'APPLIED',
          httpStatus: 200,
          delivery: {
            id: action.deliveryId,
            status: confirm ? 'PARTIALLY_DELIVERED' : 'FAILED',
            version: 2,
          },
          ...(confirm ? { orderStatus: 'PARTIALLY_DELIVERED', invoice: invoice() } : {}),
        };
      });
      return json(route, { receivedAt: new Date().toISOString(), results });
    }
    state.unhandled.push(`${method} ${path}`);
    return problem(route, 404, 'NOT_FOUND', 'Not mocked');
  });
  return state;
};
