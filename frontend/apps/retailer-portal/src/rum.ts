import { flattenRoutePatterns, routeTemplate, startRum } from '@distributor/ui/rum';
import type { ReactElement, ReactNode } from 'react';
import { createRoutesFromChildren } from 'react-router';
import { AppRoutes } from './routes';

/** The portal declares its routes as JSX; read them back as route objects (AppRoutes has no hooks). */
export const portalPatterns = (): string[] => {
  const tree = AppRoutes() as ReactElement<{ children: ReactNode }>;
  return flattenRoutePatterns(createRoutesFromChildren(tree.props.children));
};

/** FE-9.02: Core Web Vitals field data. Loaded only when VITE_RUM_ENDPOINT is set at build time. */
export const startWebVitals = (): void => {
  const patterns = portalPatterns();
  startRum({
    endpoint: import.meta.env.VITE_RUM_ENDPOINT,
    sampleRate: import.meta.env.VITE_RUM_SAMPLE_RATE,
    app: 'retailer-portal',
    release: __APP_VERSION__,
    route: () => routeTemplate(window.location.pathname, patterns),
  });
};
