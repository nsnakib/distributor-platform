import {
  collectCls,
  collectFcp,
  collectInp,
  collectLcp,
  rate,
  readTtfb,
  type Collector,
  type MetricName,
  type Rating,
} from './vitals';

export { flattenRoutePatterns, routeTemplate, UNMATCHED_ROUTE, type RouteLike } from './route';
export { rate, THRESHOLDS, type MetricName, type Rating } from './vitals';

export const DEFAULT_SAMPLE_RATE = 0.1;

export interface RumOptions {
  /** Collector URL (`VITE_RUM_ENDPOINT`). Empty or undefined switches RUM off completely. */
  endpoint: string | undefined;
  /** App name, e.g. `retailer-portal`. */
  app: string;
  /** Release, e.g. the package version. */
  release: string;
  /** Share of page loads that report, 0 to 1 (`VITE_RUM_SAMPLE_RATE`); default 0.1. */
  sampleRate?: number | string | undefined;
  /** The current route TEMPLATE (`/orders/:id`), never a real path. Called when a metric is final. */
  route: () => string;
  /** Test seams. */
  random?: () => number;
  send?: (url: string, body: Blob) => boolean;
}

export interface RumMetric {
  name: MetricName;
  value: number;
  rating: Rating;
}

/**
 * What one beacon carries. Deliberately nothing else: no URL, no query string, no ids, no user,
 * tenant, session or device identifiers, no user agent.
 */
export interface RumPayload {
  app: string;
  release: string;
  route: string;
  /** `4g`, `3g`, ... when the browser says (coarse network class), else null. */
  connection: string | null;
  metrics: RumMetric[];
}

/** `0..1`; anything unusable falls back to the default. */
export const parseSampleRate = (raw: number | string | undefined): number => {
  const value = typeof raw === 'string' ? (raw.trim() === '' ? Number.NaN : Number(raw)) : raw;
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_SAMPLE_RATE;
  return Math.min(1, Math.max(0, value));
};

/** Only same-origin paths and https URLs: a beacon must not leave over plain http. */
export const isAcceptableEndpoint = (endpoint: string, origin: string): boolean => {
  try {
    const url = new URL(endpoint, origin);
    return url.origin === origin || url.protocol === 'https:';
  } catch {
    return false;
  }
};

interface NetworkInformationLike {
  effectiveType?: string;
}

/**
 * Starts collecting Core Web Vitals and beacons them once the page is hidden or unloaded.
 * Returns a stop function. Does nothing (and observes nothing) when there is no endpoint, the
 * sample says no, or the user sends Do Not Track.
 */
export const startRum = (options: RumOptions): (() => void) => {
  const noop = () => undefined;
  const { endpoint, app, release, route } = options;
  if (!endpoint || typeof window === 'undefined') return noop;
  if (!isAcceptableEndpoint(endpoint, window.location.origin)) return noop;
  if (navigator.doNotTrack === '1') return noop;
  const random = options.random ?? Math.random;
  if (random() >= parseSampleRate(options.sampleRate)) return noop;
  const send =
    options.send ??
    ((url: string, body: Blob) =>
      typeof navigator.sendBeacon === 'function' && navigator.sendBeacon(url, body));

  // Where the visit started: load metrics belong to it even if the user navigates on.
  const landingRoute = route();
  const collectors: Partial<Record<MetricName, Collector>> = {
    FCP: collectFcp(),
    LCP: collectLcp(),
    CLS: collectCls(),
    INP: collectInp(),
  };
  const sent = new Map<MetricName, number>();

  const flush = () => {
    const metrics: RumMetric[] = [];
    const consider = (name: MetricName, value: number | undefined) => {
      if (value === undefined || !Number.isFinite(value) || sent.get(name) === value) return;
      sent.set(name, value);
      metrics.push({
        name,
        value: Number(value.toFixed(name === 'CLS' ? 4 : 1)),
        rating: rate(name, value),
      });
    };
    consider('TTFB', readTtfb());
    for (const [name, collector] of Object.entries(collectors) as [MetricName, Collector][]) {
      consider(name, collector.value());
    }
    if (metrics.length === 0) return;
    const now = route();
    const connection = (navigator as Navigator & { connection?: NetworkInformationLike }).connection
      ?.effectiveType;
    // INP and CLS describe the whole visit: they use the route the user ended on.
    const payload = (batch: RumMetric[], where: string): RumPayload => ({
      app,
      release,
      route: where,
      connection: connection ?? null,
      metrics: batch,
    });
    const landing = metrics.filter((metric) => ['TTFB', 'FCP', 'LCP'].includes(metric.name));
    const session = metrics.filter((metric) => ['INP', 'CLS'].includes(metric.name));
    for (const [batch, where] of [
      [landing, landingRoute],
      [session, now],
    ] as const) {
      if (batch.length === 0) continue;
      send(
        endpoint,
        new Blob([JSON.stringify(payload([...batch], where))], { type: 'application/json' }),
      );
    }
  };

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') flush();
  };
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', flush);

  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    removeEventListener('pagehide', flush);
    for (const collector of Object.values(collectors)) collector.stop();
  };
};
