import { ErrorBoundary, Toaster } from '@distributor/ui';
import { QueryClientProvider } from '@tanstack/react-query';
import type { i18n as I18nInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { SessionSync } from './auth/session-sync';
import { BoundaryFallback } from './layout/route-error';
import { queryClient } from './lib/query-client';
import { routes } from './router';

const router = createBrowserRouter(routes);

export function App({ i18n }: { i18n: I18nInstance }) {
  return (
    <I18nextProvider i18n={i18n}>
      <ErrorBoundary fallback={() => <BoundaryFallback />}>
        <QueryClientProvider client={queryClient}>
          <SessionSync />
          <RouterProvider router={router} />
          <Toaster />
        </QueryClientProvider>
      </ErrorBoundary>
    </I18nextProvider>
  );
}
