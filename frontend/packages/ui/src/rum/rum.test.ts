import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  flattenRoutePatterns,
  parseSampleRate,
  rate,
  routeTemplate,
  startRum,
  UNMATCHED_ROUTE,
  type RumPayload,
} from './index';
import { isAcceptableEndpoint } from './index';

type Callback = (list: { getEntries: () => PerformanceEntry[] }) => void;
const observers = new Map<string, Callback[]>();

class FakeObserver {
  static supportedEntryTypes = [
    'paint',
    'largest-contentful-paint',
    'layout-shift',
    'event',
    'navigation',
  ];
  private type = '';
  constructor(private readonly callback: Callback) {}
  observe({ type }: { type: string }) {
    this.type = type;
    observers.set(type, [...(observers.get(type) ?? []), this.callback]);
  }
  disconnect() {
    observers.set(
      this.type,
      (observers.get(this.type) ?? []).filter((callback) => callback !== this.callback),
    );
  }
}

const emit = (type: string, ...entries: Record<string, unknown>[]) => {
  for (const callback of observers.get(type) ?? []) {
    callback({ getEntries: () => entries as unknown as PerformanceEntry[] });
  }
};

const hide = () => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
};

const sent: { url: string; payload: RumPayload }[] = [];
const send = vi.fn(async (url: string, body: Blob) => {
  sent.push({ url, payload: JSON.parse(await body.text()) as RumPayload });
  return true;
});

const start = (overrides: Partial<Parameters<typeof startRum>[0]> = {}) =>
  startRum({
    endpoint: '/rum',
    app: 'retailer-portal',
    release: '1.2.3',
    sampleRate: 1,
    route: () => '/orders/:id',
    random: () => 0,
    send: (url, body) => {
      void send(url, body);
      return true;
    },
    ...overrides,
  });

const flushed = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  observers.clear();
  sent.length = 0;
  send.mockClear();
  vi.stubGlobal('PerformanceObserver', FakeObserver);
  Object.defineProperty(navigator, 'doNotTrack', { value: null, configurable: true });
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
    { responseStart: 312.449 } as PerformanceNavigationTiming,
  ]);
});
afterEach(() => {
  vi.unstubAllGlobals();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('RUM reporting (FE-9.02)', () => {
  it('does nothing without an endpoint: observes nothing, sends nothing', () => {
    const stop = start({ endpoint: undefined });
    expect(observers.size).toBe(0);
    hide();
    expect(send).not.toHaveBeenCalled();
    stop();
    expect(start({ endpoint: '' })).toBeTypeOf('function');
    expect(observers.size).toBe(0);
  });

  it('is skipped by sampling and by Do Not Track', () => {
    start({ sampleRate: 0.1, random: () => 0.5 });
    expect(observers.size).toBe(0);
    Object.defineProperty(navigator, 'doNotTrack', { value: '1', configurable: true });
    start();
    expect(observers.size).toBe(0);
  });

  it('refuses a plain http endpoint on another origin', () => {
    expect(isAcceptableEndpoint('/rum', 'https://shop.example.com')).toBe(true);
    expect(isAcceptableEndpoint('https://rum.example.com/v1', 'https://shop.example.com')).toBe(
      true,
    );
    expect(isAcceptableEndpoint('http://rum.example.com/v1', 'https://shop.example.com')).toBe(
      false,
    );
    start({ endpoint: 'http://evil.example.com/collect' });
    expect(observers.size).toBe(0);
  });

  it('collects LCP, FCP, CLS, INP and TTFB and beacons them when the page is hidden', async () => {
    const stop = start();
    emit(
      'paint',
      { name: 'first-paint', startTime: 100 },
      { name: 'first-contentful-paint', startTime: 900.04 },
    );
    emit('largest-contentful-paint', { startTime: 1200 }, { startTime: 2100.55 });
    emit(
      'layout-shift',
      { startTime: 1000, value: 0.04, hadRecentInput: false },
      { startTime: 1500, value: 0.03, hadRecentInput: false },
      { startTime: 1600, value: 0.5, hadRecentInput: true },
      // More than 1 s later: a new window, smaller than the first (0.07).
      { startTime: 5000, value: 0.02, hadRecentInput: false },
    );
    emit(
      'event',
      { interactionId: 1, duration: 56 },
      { interactionId: 1, duration: 120 },
      { interactionId: 2, duration: 88 },
      { interactionId: 0, duration: 900 },
    );
    hide();
    await flushed();

    expect(send).toHaveBeenCalledTimes(2);
    const byRoute = Object.fromEntries(
      sent.map(({ payload }) => [payload.metrics[0]?.name ?? '', payload]),
    ) as Record<string, RumPayload | undefined>;
    const landing = byRoute.TTFB;
    expect(landing?.metrics).toEqual([
      { name: 'TTFB', value: 312.4, rating: 'good' },
      { name: 'FCP', value: 900, rating: 'good' },
      { name: 'LCP', value: 2100.6, rating: 'good' },
    ]);
    expect(byRoute.CLS?.metrics).toEqual([
      { name: 'CLS', value: 0.07, rating: 'good' },
      { name: 'INP', value: 120, rating: 'good' },
    ]);
    expect(sent.every(({ url }) => url === '/rum')).toBe(true);
    stop();
    expect(observers.get('paint')).toEqual([]);
  });

  it('sends only app, release, route template, connection class and metrics: no PII', async () => {
    window.history.replaceState(
      {},
      '',
      '/orders/0b1c2d3e-aaaa-bbbb-cccc-1234567890ab?phone=%2B8801711000000#x',
    );
    start({ route: () => routeTemplate(location.pathname, ['/orders/:id']) });
    emit('paint', { name: 'first-contentful-paint', startTime: 500 });
    hide();
    await flushed();
    const payload = sent[0]?.payload;
    expect(Object.keys(payload ?? {}).sort()).toEqual(
      ['app', 'connection', 'metrics', 'release', 'route'].sort(),
    );
    expect(payload?.route).toBe('/orders/:id');
    expect(payload?.app).toBe('retailer-portal');
    expect(payload?.release).toBe('1.2.3');
    const wire = JSON.stringify(payload);
    for (const secret of ['0b1c2d3e', 'phone', '8801711000000', 'demo']) {
      expect(wire).not.toContain(secret);
    }
    window.history.replaceState({}, '', '/');
  });

  it('does not send the same value twice (visibility hidden, then pagehide)', async () => {
    start();
    emit('paint', { name: 'first-contentful-paint', startTime: 500 });
    hide();
    window.dispatchEvent(new Event('pagehide'));
    await flushed();
    expect(sent.flatMap(({ payload }) => payload.metrics.map((metric) => metric.name))).toEqual([
      'TTFB',
      'FCP',
      'CLS',
    ]);
  });

  it('attributes INP and CLS to the route the user ended on', async () => {
    let current = '/catalogue';
    start({ route: () => current });
    emit('paint', { name: 'first-contentful-paint', startTime: 500 });
    emit('event', { interactionId: 4, duration: 90 });
    current = '/cart';
    hide();
    await flushed();
    expect(
      sent.map(({ payload }) => [payload.route, payload.metrics.map((metric) => metric.name)]),
    ).toEqual([
      ['/catalogue', ['TTFB', 'FCP']],
      ['/cart', ['CLS', 'INP']],
    ]);
  });
});

describe('helpers', () => {
  it('rates by the web.dev thresholds', () => {
    expect(rate('LCP', 2500)).toBe('good');
    expect(rate('LCP', 2501)).toBe('needs-improvement');
    expect(rate('LCP', 4001)).toBe('poor');
    expect(rate('CLS', 0.26)).toBe('poor');
    expect(rate('INP', 200)).toBe('good');
  });

  it('parses the sample rate defensively', () => {
    expect(parseSampleRate('0.25')).toBe(0.25);
    expect(parseSampleRate(5)).toBe(1);
    expect(parseSampleRate(-1)).toBe(0);
    expect(parseSampleRate('')).toBe(0.1);
    expect(parseSampleRate('abc')).toBe(0.1);
    expect(parseSampleRate(undefined)).toBe(0.1);
  });

  it('maps a path to a route template and never reports unknown paths', () => {
    const patterns = flattenRoutePatterns([
      {
        path: '/',
        children: [
          { index: true },
          { path: 'orders', children: [{ index: true }, { path: ':id' }, { path: 'new' }] },
          { path: 'login' },
          { path: '*' },
        ],
      },
    ]);
    expect(patterns).toEqual(
      expect.arrayContaining(['/', '/orders', '/orders/:id', '/orders/new', '/login']),
    );
    expect(routeTemplate('/orders/0b1c-uuid?x=1#h', patterns)).toBe('/orders/:id');
    expect(routeTemplate('/orders/new', patterns)).toBe('/orders/new');
    expect(routeTemplate('/', patterns)).toBe('/');
    expect(
      routeTemplate(
        '/secret/john-smith',
        patterns.filter((pattern) => pattern !== '/*'),
      ),
    ).toBe(UNMATCHED_ROUTE);
  });
});
