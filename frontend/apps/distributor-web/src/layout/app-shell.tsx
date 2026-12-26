import { authSession } from '@distributor/api-client';
import {
  Alert,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  LanguageSwitcher,
  SideSheet,
  useRouteAnnouncer,
} from '@distributor/ui';
import { FormatProvider } from '@distributor/ui/i18n';
import { ChevronDown, LogOut, MoreHorizontal, UserCircle } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigation } from 'react-router';
import { usePermissions } from '../auth/use-permission';
import { useMe } from '../auth/use-me';
import { NotificationBell } from '../features/notifications/notification-bell';
import { useOnline } from '../lib/use-online';
import { NAV_GROUPS, PHONE_BAR_ITEMS, type NavGroup, type NavItem } from './nav-items';

/** Nav entries the user may open, grouped; empty groups are dropped (hide, never grey out). */
function useVisibleNav(): NavGroup[] {
  const { permissions } = usePermissions();
  return NAV_GROUPS.map((group) => ({
    ...group,
    items: group.items.filter((item) => !item.permission || permissions.has(item.permission)),
  })).filter((group) => group.items.length > 0);
}

const linkClass = ({ isActive }: { isActive: boolean }) =>
  cn(
    'flex min-h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors hover:bg-accent',
    isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
  );

function GroupedLinks({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      {groups.map((group) => (
        <div key={group.id} className="grid gap-1">
          {group.labelKey ? (
            <p className="mt-3 px-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {t(group.labelKey)}
            </p>
          ) : null}
          {group.items.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              className={linkClass}
              {...(item.reloadDocument ? { reloadDocument: true } : {})}
              {...(onNavigate ? { onClick: onNavigate } : {})}
            >
              <item.icon className="size-4" aria-hidden="true" />
              {t(item.labelKey)}
            </NavLink>
          ))}
        </div>
      ))}
    </>
  );
}

/** Phone bottom bar: Home, the busiest screens the user may open, and "More" with everything. */
function PhoneBar({ groups }: { groups: NavGroup[] }) {
  const { t } = useTranslation();
  const [more, setMore] = useState(false);
  const all = groups.flatMap((group) => group.items);
  const bar: NavItem[] = [
    ...all.filter((item) => item.to === '/'),
    ...PHONE_BAR_ITEMS.flatMap((to) => all.filter((item) => item.to === to)),
  ];
  const barClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'flex min-h-touch flex-1 flex-col items-center justify-center gap-0.5 px-1 text-[11px]',
      isActive ? 'text-primary' : 'text-muted-foreground',
    );
  return (
    <>
      <nav
        aria-label={t('nav.label')}
        className="fixed inset-x-0 bottom-0 z-30 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {bar.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end ?? false}
            className={barClass}
            {...(item.reloadDocument ? { reloadDocument: true } : {})}
          >
            <item.icon className="size-5" aria-hidden="true" />
            <span className="truncate">{t(item.labelKey)}</span>
          </NavLink>
        ))}
        <button
          type="button"
          className={cn(barClass({ isActive: false }), 'bg-transparent')}
          aria-haspopup="dialog"
          onClick={() => setMore(true)}
        >
          <MoreHorizontal className="size-5" aria-hidden="true" />
          <span className="truncate">{t('nav.more')}</span>
        </button>
      </nav>
      <SideSheet open={more} onOpenChange={setMore} title={t('nav.more')}>
        <nav aria-label={t('nav.all')} className="grid gap-1 pb-4">
          <GroupedLinks groups={groups} onNavigate={() => setMore(false)} />
        </nav>
      </SideSheet>
    </>
  );
}

function AccountMenu() {
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="gap-2">
          <UserCircle aria-hidden="true" />
          <span className="max-w-40 truncate">{me.data?.displayName ?? t('nav.account')}</span>
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{me.data?.displayName}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void navigate('/account')}>
          <UserCircle aria-hidden="true" />
          {t('nav.account')}
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            void authSession.logout().then(() => navigate('/login', { replace: true }));
          }}
        >
          <LogOut aria-hidden="true" />
          {t('common.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** DW-SYS-01: grouped side navigation (inline-start) on desktop, bottom tabs plus More on phones. */
export function AppShell() {
  const { t } = useTranslation();
  const me = useMe();
  const groups = useVisibleNav();
  const online = useOnline();
  const navigation = useNavigation();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);

  // Title from the page heading, and focus to the main region after client-side navigation, so
  // screen readers announce the new screen.
  useRouteAnnouncer({ pathname: location.pathname, mainRef, appName: t('common.appName') });

  return (
    <FormatProvider timeZone={me.data?.tenant.timeZone} currency={me.data?.tenant.currency}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-4 focus:py-2"
      >
        {t('common.skipToContent')}
      </a>
      <div className="flex min-h-dvh">
        <aside className="hidden w-60 shrink-0 border-e bg-sidebar md:block">
          <div className="flex h-14 items-center border-b px-4">
            <Link to="/" className="truncate font-semibold">
              {me.data?.tenant.name ?? t('common.appName')}
            </Link>
          </div>
          <nav aria-label={t('nav.label')} className="grid gap-1 p-3">
            <GroupedLinks groups={groups} />
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur">
            <span className="truncate font-semibold md:hidden">
              {me.data?.tenant.name ?? t('common.appName')}
            </span>
            <div className="ms-auto flex items-center gap-2">
              <LanguageSwitcher />
              <NotificationBell />
              <AccountMenu />
            </div>
          </header>
          {navigation.state === 'loading' ? (
            <div
              role="progressbar"
              aria-label={t('common.loading')}
              className="h-0.5 w-full animate-pulse bg-primary"
            />
          ) : null}
          {!online ? (
            <Alert variant="warning" className="rounded-none border-x-0">
              {t('shell.offline')}
            </Alert>
          ) : null}
          <main
            id="main"
            ref={mainRef}
            tabIndex={-1}
            className="mx-auto w-full max-w-6xl flex-1 p-4 pb-24 outline-none md:p-6 md:pb-6"
          >
            <Outlet />
          </main>
        </div>
      </div>

      <PhoneBar groups={groups} />
    </FormatProvider>
  );
}
