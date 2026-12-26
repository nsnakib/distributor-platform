import { useGetPortalMe } from '@distributor/api-client';
import { ErrorBoundary, PageSkeleton, useRouteAnnouncer } from '@distributor/ui';
import { FormatProvider } from '@distributor/ui/i18n';
import { Bell, WifiOff } from 'lucide-react';
import { Suspense, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useLocation } from 'react-router';
import { useOnline } from '../lib/use-online';
import { BottomNav } from './bottom-nav';
import { LanguageToggle } from './language-toggle';
import { BoundaryFallback } from './route-error';

/**
 * Frame of the signed-in screens: top bar with the distributor name, notifications and language,
 * an offline banner, and the bottom navigation (thumb reach on phones).
 */
export function AuthedLayout() {
  const { t } = useTranslation();
  const online = useOnline();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer({ pathname: location.pathname, mainRef, appName: t('portal.title') });
  const me = useGetPortalMe({ query: { select: (response) => response.data } });
  return (
    <FormatProvider
      timeZone={me.data?.distributor.timeZone}
      currency={me.data?.distributor.currency}
      region={me.data?.distributor.countryCode}
    >
      <div className="flex min-h-dvh flex-col bg-muted/30">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:p-3"
        >
          {t('common.skipToContent')}
        </a>
        <header className="sticky top-0 z-20 flex min-h-14 items-center justify-between gap-2 border-b bg-background px-4">
          <Link to="/" className="min-h-touch flex min-w-0 items-center truncate font-semibold">
            {me.data?.distributor.name ?? t('portal.title')}
          </Link>
          <div className="flex items-center gap-1">
            <Link
              to="/notifications"
              className="relative flex min-h-touch min-w-touch items-center justify-center rounded-md hover:bg-accent"
              aria-label={t('portal.notifications.link')}
            >
              <Bell className="size-5" aria-hidden="true" />
            </Link>
            <LanguageToggle />
          </div>
        </header>
        {online ? null : (
          <div
            role="status"
            className="flex items-center gap-2 border-b border-warning/60 bg-warning/20 px-4 py-2 text-sm"
          >
            <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            {t('portal.offline.banner')}
          </div>
        )}
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-md flex-1 p-4 pb-24 outline-none"
        >
          <ErrorBoundary key={location.pathname} fallback={() => <BoundaryFallback />}>
            <Suspense fallback={<PageSkeleton rows={4} />}>
              <Outlet />
            </Suspense>
          </ErrorBoundary>
        </main>
        <BottomNav />
      </div>
    </FormatProvider>
  );
}
