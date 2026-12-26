import { PageSkeleton, useRouteAnnouncer } from '@distributor/ui';
import { Suspense, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';
import { LanguageToggle } from './language-toggle';

/** Frame of the signed-out screens (login, status): small, so the first screen loads fast. */
export function GuestLayout() {
  const { t } = useTranslation();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer({ pathname: location.pathname, mainRef, appName: t('portal.title') });
  return (
    <div className="flex min-h-dvh flex-col bg-muted/30">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-3"
      >
        {t('common.skipToContent')}
      </a>
      <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-2 border-b bg-background px-4">
        <span className="truncate font-semibold">{t('portal.title')}</span>
        <LanguageToggle />
      </header>
      <main
        id="main"
        ref={mainRef}
        tabIndex={-1}
        className="mx-auto w-full max-w-md flex-1 p-4 outline-none"
      >
        <Suspense fallback={<PageSkeleton rows={3} />}>
          <Outlet />
        </Suspense>
      </main>
      <footer className="px-4 pb-6 text-center text-xs text-muted-foreground" dir="ltr">
        {t('portal.address', { host: window.location.host })}
      </footer>
    </div>
  );
}
