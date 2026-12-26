import { configureApiClient } from '@distributor/api-client';
import { createQueryClient } from '@distributor/api-client/react';
import { createLazyI18n } from '@distributor/ui/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { useEffect } from 'react';
import { MemoryRouter, useLocation, type Location } from 'react-router';
import { SessionSync } from '../src/auth/session-sync';
import { LazyToaster } from '../src/layout/lazy-toaster';
import { appMessages } from '../src/i18n';
import { AppRoutes } from '../src/routes';

export interface RouteProbe {
  current: Location;
}

const Probe = ({ probeRef }: { probeRef: RouteProbe }) => {
  const location = useLocation();
  useEffect(() => {
    probeRef.current = location;
  });
  return null;
};

/** Render the portal route tree at `path` with fresh providers (English unless told otherwise). */
export const renderRoute = async (
  path: string | { pathname: string; state?: unknown },
  { language = 'en' }: { language?: 'en' | 'bn' } = {},
) => {
  const i18n = await createLazyI18n({ messages: appMessages, language });
  configureApiClient({ language: () => language });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({
    queries: { retry: false, staleTime: Infinity, gcTime: Infinity },
  });
  const probe = {} as RouteProbe;
  const entry = typeof path === 'string' ? path : path;
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <SessionSync />
        <MemoryRouter initialEntries={[entry]}>
          <Probe probeRef={probe} />
          <AppRoutes />
        </MemoryRouter>
        <LazyToaster />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return {
    i18n,
    queryClient,
    /** Where the router is now, e.g. `location().pathname`. */
    location: () => probe.current,
    ...view,
  };
};
