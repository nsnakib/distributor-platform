import '@testing-library/jest-dom/vitest';
import { authSession } from '@distributor/api-client';
import { api } from '@distributor/api-client/testing';
import { cleanup, configure } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { emptyCart, portalMe } from './fixtures';

// jsdom lacks ResizeObserver, which Radix dialogs use.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Whole-suite runs are CPU bound (many jsdom workers); give async queries room.
configure({ asyncUtilTimeout: 5000 });

// Every signed-in screen sits in the frame that reads the shop (`/portal/me`) and the cart count.
// Tests that care override these with `server.use`.
export const server = setupServer(
  http.get(api('/portal/me'), () => HttpResponse.json(portalMe())),
  http.get(api('/portal/cart'), () => HttpResponse.json(emptyCart())),
);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  authSession.reset();
  server.resetHandlers();
  window.localStorage.clear();
});
afterAll(() => server.close());
