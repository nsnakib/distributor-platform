/**
 * Dependency-free Core Web Vitals collectors on PerformanceObserver (FE-9.02). Each `observe*`
 * returns a getter for the current value (undefined until there is one) and a stop function.
 * Definitions follow web.dev: LCP is the last largest-contentful-paint entry, CLS the largest
 * session window of layout shifts (1 s gap, 5 s cap), INP the (near) worst interaction latency,
 * FCP the first-contentful-paint entry, TTFB the response start of the navigation.
 */

export type MetricName = 'LCP' | 'INP' | 'CLS' | 'TTFB' | 'FCP';
export type Rating = 'good' | 'needs-improvement' | 'poor';

/** [good up to, poor from] in the metric's unit (ms; CLS is unitless). */
export const THRESHOLDS: Record<MetricName, readonly [number, number]> = {
  LCP: [2500, 4000],
  INP: [200, 500],
  CLS: [0.1, 0.25],
  FCP: [1800, 3000],
  TTFB: [800, 1800],
};

export const rate = (name: MetricName, value: number): Rating => {
  const [good, poor] = THRESHOLDS[name];
  return value <= good ? 'good' : value > poor ? 'poor' : 'needs-improvement';
};

export interface Collector {
  value: () => number | undefined;
  stop: () => void;
}

/** Layout shift entries carry fields the DOM typings do not have. */
interface LayoutShiftEntry extends PerformanceEntry {
  value: number;
  hadRecentInput: boolean;
}
interface EventTimingEntry extends PerformanceEntry {
  interactionId?: number;
}

type Observe = (
  type: string,
  onEntries: (entries: PerformanceEntry[]) => void,
  options?: PerformanceObserverInit & { durationThreshold?: number },
) => () => void;

/** Subscribe to one entry type; unsupported types are ignored (older Safari lacks INP and LCP). */
export const observe: Observe = (type, onEntries, options = {}) => {
  if (typeof PerformanceObserver === 'undefined') return () => undefined;
  if (!PerformanceObserver.supportedEntryTypes.includes(type)) return () => undefined;
  const observer = new PerformanceObserver((list) => onEntries(list.getEntries()));
  try {
    observer.observe({ type, buffered: true, ...options });
  } catch {
    return () => undefined;
  }
  return () => observer.disconnect();
};

export const collectFcp = (): Collector => {
  let value: number | undefined;
  const stop = observe('paint', (entries) => {
    for (const entry of entries) {
      if (entry.name === 'first-contentful-paint') value = entry.startTime;
    }
  });
  return { value: () => value, stop };
};

export const collectLcp = (): Collector => {
  let value: number | undefined;
  let stopObserver = (): void => undefined;
  const finish = () => stopObserver();
  stopObserver = observe('largest-contentful-paint', (entries) => {
    const last = entries.at(-1);
    if (last) value = last.startTime;
  });
  // The browser stops reporting LCP at the first user input; stop listening then too.
  for (const type of ['keydown', 'pointerdown'] as const) {
    addEventListener(type, finish, { once: true, passive: true, capture: true });
  }
  return {
    value: () => value,
    stop: () => {
      finish();
      for (const type of ['keydown', 'pointerdown'] as const) {
        removeEventListener(type, finish, { capture: true });
      }
    },
  };
};

export const collectCls = (): Collector => {
  let largest = 0;
  let current = 0;
  let windowStart = 0;
  let lastShift = 0;
  let seen = false;
  const stop = observe('layout-shift', (entries) => {
    for (const raw of entries) {
      const entry = raw as LayoutShiftEntry;
      if (entry.hadRecentInput) continue;
      seen = true;
      if (
        current > 0 &&
        entry.startTime - lastShift < 1000 &&
        entry.startTime - windowStart < 5000
      ) {
        current += entry.value;
      } else {
        current = entry.value;
        windowStart = entry.startTime;
      }
      lastShift = entry.startTime;
      largest = Math.max(largest, current);
    }
  });
  // CLS is 0 for a page that never shifted; report it only if the browser can measure shifts.
  const supported =
    typeof PerformanceObserver !== 'undefined' &&
    PerformanceObserver.supportedEntryTypes.includes('layout-shift');
  return { value: () => (seen || supported ? largest : undefined), stop };
};

export const collectInp = (): Collector => {
  const longestById = new Map<number, number>();
  const stop = observe(
    'event',
    (entries) => {
      for (const raw of entries) {
        const entry = raw as EventTimingEntry;
        if (!entry.interactionId) continue;
        const known = longestById.get(entry.interactionId) ?? 0;
        longestById.set(entry.interactionId, Math.max(known, entry.duration));
      }
    },
    { durationThreshold: 40 },
  );
  return {
    value: () => {
      if (longestById.size === 0) return undefined;
      // One of every 50 interactions is ignored (the 98th percentile), so a single hiccup does not decide.
      const sorted = [...longestById.values()].sort((a, b) => b - a);
      return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length / 50))];
    },
    stop,
  };
};

export const readTtfb = (): number | undefined => {
  if (typeof performance === 'undefined') return undefined;
  const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
  return navigation && navigation.responseStart > 0 ? navigation.responseStart : undefined;
};
