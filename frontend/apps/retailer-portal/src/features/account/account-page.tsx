import {
  ApiError,
  authSession,
  useGetPortalAccount,
  useGetPortalMe,
} from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';
import { Button, Card, CardContent, PageSkeleton } from '@distributor/ui';
import { Bell, CreditCard, FileText, LogOut, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { BalanceCard } from './balance-card';

/** RP-PRO-01 and RP-ACC-01: shop details, balance (only when the API returns it), shortcuts, sign out. */
export function AccountPage() {
  const { t } = useTranslation();
  const { user } = useSession();
  const navigate = useNavigate();
  const me = useGetPortalMe({ query: { select: (response) => response.data } });
  // 404 means the distributor hides balances (D38): then no balance UI at all, and no zero.
  const account = useGetPortalAccount({
    query: { retry: false, select: (response) => response.data },
  });
  const hidden = account.error instanceof ApiError && account.error.status === 404;
  const [signingOut, setSigningOut] = useState(false);

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.account.title')}</h1>
      <Card>
        <CardContent className="grid gap-1 p-4">
          <p className="text-lg font-semibold">{me.data?.retailer.name ?? user?.displayName}</p>
          {me.data ? (
            <p className="text-sm text-muted-foreground">
              <span dir="ltr">{me.data.retailer.code}</span> · {me.data.distributor.name}
            </p>
          ) : null}
          <p className="text-sm text-muted-foreground">{user?.displayName}</p>
        </CardContent>
      </Card>

      {account.isPending && account.fetchStatus !== 'paused' ? <PageSkeleton rows={1} /> : null}
      {account.data ? <BalanceCard account={account.data} /> : null}

      <nav aria-label={t('portal.account.links')}>
        <ul className="grid gap-2">
          {account.data && !hidden ? (
            <li>
              <ShortcutLink to="/invoices" icon={<FileText aria-hidden="true" />}>
                {t('portal.orders.invoices')}
              </ShortcutLink>
            </li>
          ) : null}
          <li>
            <ShortcutLink to="/payments" icon={<CreditCard aria-hidden="true" />}>
              {t('portal.payments.title')}
            </ShortcutLink>
          </li>
          <li>
            <ShortcutLink to="/returns" icon={<Undo2 aria-hidden="true" />}>
              {t('portal.returns.title')}
            </ShortcutLink>
          </li>
          <li>
            <ShortcutLink to="/notifications" icon={<Bell aria-hidden="true" />}>
              {t('portal.notifications.title')}
            </ShortcutLink>
          </li>
        </ul>
      </nav>

      <Button
        variant="outline"
        size="touch"
        loading={signingOut}
        onClick={() => {
          setSigningOut(true);
          void authSession.logout().then(() => navigate('/login', { replace: true }));
        }}
      >
        <LogOut aria-hidden="true" />
        {t('portal.home.signOut')}
      </Button>
    </div>
  );
}

function ShortcutLink({
  to,
  icon,
  children,
}: {
  to: string;
  icon: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Link
      to={to}
      className="flex min-h-14 items-center gap-3 rounded-lg border bg-background px-4 font-medium hover:bg-accent"
    >
      {icon}
      {children}
    </Link>
  );
}
