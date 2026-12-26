import '@testing-library/jest-dom/vitest';
import { cleanup, configure } from '@testing-library/react';
import { api } from '@distributor/api-client/testing';
import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

// jsdom lacks ResizeObserver, which Radix checkboxes and popovers use.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Whole-suite runs are CPU bound (many jsdom workers); give async queries room.
configure({ asyncUtilTimeout: 5000 });

// Every screen sits in the app shell, whose bell polls the unread count; the home page asks
// whether setup is finished. Tests that care override these with `server.use`.
export const server = setupServer(
  http.get(api('/notifications/unread-count'), () => HttpResponse.json({ count: 0 })),
  http.get(api('/onboarding'), () =>
    HttpResponse.json({ steps: [], goLiveDate: '2026-01-01', live: true, readyToGoLive: false }),
  ),
);

beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
  window.localStorage.clear();
});
afterAll(() => server.close());
