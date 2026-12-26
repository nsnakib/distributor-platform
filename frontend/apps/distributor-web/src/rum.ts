import { flattenRoutePatterns, routeTemplate, startRum } from '@distributor/ui/rum';
import { routes } from './router';

/** FE-9.02: Core Web Vitals field data. Loaded only when VITE_RUM_ENDPOINT is set at build time. */
export const startWebVitals = (): void => {
  const patterns = flattenRoutePatterns(routes);
  startRum({
    endpoint: import.meta.env.VITE_RUM_ENDPOINT,
    sampleRate: import.meta.env.VITE_RUM_SAMPLE_RATE,
    app: 'distributor-web',
    release: __APP_VERSION__,
    route: () => routeTemplate(window.location.pathname, patterns),
  });
};
