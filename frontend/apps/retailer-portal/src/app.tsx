import { ErrorBoundary } from '@distributor/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import type { i18n as I18nInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { BrowserRouter } from 'react-router';
import { SessionSync } from './auth/session-sync';
import { BoundaryFallback } from './layout/route-error';
import { LazyToaster } from './layout/lazy-toaster';
import { queryClient } from './lib/query-client';
import { AppRoutes } from './routes';

export function App({ i18n }: { i18n: I18nInstance }) {
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary fallback={() => <BoundaryFallback />}>
        <QueryClientProvider client={queryClient}>
          <SessionSync />
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
          <LazyToaster />
        </QueryClientProvider>
      </ErrorBoundary>
    </I18nextProvider>
  );
}
