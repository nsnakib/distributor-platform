import { getTenantSlug } from '@distributor/api-client';
import {
  Alert,
  Card,
  CardContent,
  CardHeader,
  LanguageSwitcher,
  useRouteAnnouncer,
} from '@distributor/ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';

/** Centered card for sign-in flows with a language switch and the workspace address (D50). */
export function AuthLayout() {
  const { t } = useTranslation();
  const tenant = getTenantSlug();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer({ pathname: location.pathname, mainRef, appName: t('common.appName') });
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-muted/40 p-4">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2"
      >
        {t('common.skipToContent')}
      </a>
      <header className="flex w-full max-w-md items-center justify-between">
        <span className="font-semibold">{t('common.appName')}</span>
        <LanguageSwitcher />
      </header>
      <main id="main" ref={mainRef} tabIndex={-1} className="w-full max-w-md outline-none">
        <Card>
          <CardHeader className="pb-2">
            <p className="text-sm text-muted-foreground" dir="ltr">
              {t('common.workspace', { host: window.location.host })}
            </p>
          </CardHeader>
          <CardContent className="grid gap-4">
            {tenant ? null : (
              <Alert variant="warning" title={t('states.noTenant.title')}>
                {t('states.noTenant.description', { example: 'demo.app.localhost:5173' })}
              </Alert>
            )}
            <Outlet />
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
