import { LanguageSwitcher, useRouteAnnouncer } from '@distributor/ui';
import { FormatProvider } from '@distributor/ui/i18n';
import { Home } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, useLocation } from 'react-router';
import { useMe } from '../../auth/use-me';
import { getDeliveryRuntime } from './offline/runtime';
import { SyncIndicator } from './sync-indicator';

/** Phone-first frame of the driver's app: a slim header with the sync status, one column. */
export function DeliveryLayout() {
  const { t } = useTranslation();
  const me = useMe();
  const runtime = getDeliveryRuntime();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  useRouteAnnouncer({ pathname: location.pathname, mainRef, appName: t('delivery.title') });

  useEffect(() => {
    runtime.engine.start();
  }, [runtime]);

  const profile = me.data;
  useEffect(() => {
    // Keep who is signed in on the phone: the app can then open from storage without network.
    if (!profile) return;
    void runtime.store.setProfile({
      userId: profile.id,
      me: profile,
      savedAt: new Date().toISOString(),
    });
  }, [profile, runtime]);

  return (
    <FormatProvider timeZone={me.data?.tenant.timeZone} currency={me.data?.tenant.currency}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2"
      >
        {t('common.skipToContent')}
      </a>
      <div className="min-h-dvh bg-background">
        <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur">
          <div className="mx-auto flex h-14 max-w-xl items-center gap-2 px-3">
            <Link
              to="/delivery"
              className="inline-flex min-h-touch min-w-0 items-center truncate text-lg font-semibold"
            >
              {t('delivery.title')}
            </Link>
            <div className="ms-auto flex items-center gap-1">
              <LanguageSwitcher touch />
              <Link
                to="/"
                aria-label={t('delivery.home')}
                className="inline-flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Home aria-hidden="true" className="size-5" />
              </Link>
            </div>
          </div>
          <SyncIndicator />
        </header>
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          className="mx-auto w-full max-w-xl p-3 pb-24 outline-none"
        >
          <Outlet />
        </main>
      </div>
    </FormatProvider>
  );
}
