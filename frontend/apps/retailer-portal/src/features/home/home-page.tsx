import { useGetPortalAccount, useGetPortalMe, useListPortalOrders } from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';
import { Button, Card, CardContent } from '@distributor/ui';
import { RotateCcw, Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDisplay } from '../../lib/display';
import { useOnline } from '../../lib/use-online';
import { BalanceCard } from '../account/balance-card';
import { OrderStatusChip } from '../orders/status';
import { useReorder } from '../orders/use-reorder';

/** RP-HOME-01: greeting, the fast path to reorder, recent orders, balance when shown. */
export function HomePage() {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const { user } = useSession();
  // Shop and distributor names come from `GET /portal/me`; the greeting works without them.
  const portalMe = useGetPortalMe({ query: { select: (response) => response.data } });
  const orders = useListPortalOrders(
    { limit: 3 },
    { query: { select: (response) => response.data.items } },
  );
  const account = useGetPortalAccount({
    query: { retry: false, select: (response) => response.data },
  });
  const reorder = useReorder();
  const last = orders.data?.[0];

  return (
    <div className="grid gap-5">
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold">
          {t('portal.home.greeting', { name: user?.displayName ?? '' })}
        </h1>
        {portalMe.data ? (
          <p className="text-muted-foreground">
            {t('portal.home.shop', {
              shop: portalMe.data.retailer.name,
              distributor: portalMe.data.distributor.name,
            })}
          </p>
        ) : (
          <p className="text-muted-foreground">{t('portal.home.subtitle')}</p>
        )}
      </div>

      <div className="grid gap-2">
        <Button asChild size="touch">
          <Link to="/catalogue">
            <Store aria-hidden="true" />
            {t('portal.home.browse')}
          </Link>
        </Button>
        {last ? (
          <Button
            type="button"
            variant="outline"
            size="touch"
            loading={reorder.pendingId === last.id}
            disabled={!online}
            onClick={() => void reorder.run(last.id)}
          >
            <RotateCcw aria-hidden="true" />
            {t('portal.home.reorderLast')}
          </Button>
        ) : null}
        {reorder.error ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {reorder.error}
          </p>
        ) : null}
      </div>

      {account.data ? <BalanceCard account={account.data} /> : null}

      {orders.data && orders.data.length > 0 ? (
        <section aria-labelledby="recent-orders" className="grid gap-2">
          <h2 id="recent-orders" className="text-base font-semibold">
            {t('portal.home.recent')}
          </h2>
          <ul className="grid gap-2">
            {orders.data.map((order) => (
              <li key={order.id}>
                <Card>
                  <CardContent className="p-0">
                    <Link to={`/orders/${order.id}`} className="grid min-h-16 gap-1 rounded-xl p-4">
                      <span className="flex items-start justify-between gap-2">
                        <span className="font-semibold" dir="ltr">
                          {order.orderNo ?? t('portal.orders.noNumber')}
                        </span>
                        <OrderStatusChip order={order} />
                      </span>
                      <span className="text-sm text-muted-foreground">
                        {display.date(order.submittedAt ?? order.createdAt)} ·{' '}
                        {display.money(order.total)}
                      </span>
                    </Link>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
          <Button asChild variant="link" size="touch" className="justify-self-start px-0">
            <Link to="/orders">{t('portal.home.allOrders')}</Link>
          </Button>
        </section>
      ) : null}
    </div>
  );
}
