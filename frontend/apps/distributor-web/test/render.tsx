import { configureApiClient } from '@distributor/api-client';
import { createQueryClient } from '@distributor/api-client/react';
import { Toaster } from '@distributor/ui';
import { createI18n } from '@distributor/ui/i18n';
import { QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { SessionSync } from '../src/auth/session-sync';
import { appMessages } from '../src/i18n';
import { routes } from '../src/router';

/** Render the real route tree at `path` with fresh providers (English). */
export const renderRoute = async (path: string) => {
  const i18n = await createI18n({ messages: appMessages, language: 'en' });
  configureApiClient({ language: () => 'en' });
  const queryClient = createQueryClient();
  queryClient.setDefaultOptions({ queries: { retry: false, staleTime: Infinity } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <SessionSync />
        <RouterProvider router={router} />
        <Toaster />
      </QueryClientProvider>
    </I18nextProvider>,
  );
  return { router, queryClient, ...view };
};
