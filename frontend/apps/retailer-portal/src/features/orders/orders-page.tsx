import {
  useListPortalOrdersInfinite,
  type OrderStatus,
  type PortalOrderSummary,
} from '@distributor/api-client';
import { Alert, Button, Card, CardContent, EmptyState, PageSkeleton } from '@distributor/ui';
import { RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useOnline } from '../../lib/use-online';
import { OrderStatusChip } from './status';
import { useReorder } from './use-reorder';

/** Retailer wording for the filter chips; the API filters on the canonical status. */
const FILTERS: { value: '' | OrderStatus; label: string }[] = [
  { value: '', label: 'all' },
  { value: 'ON_HOLD', label: 'UNDER_REVIEW' },
  { value: 'ACCEPTED', label: 'ACCEPTED' },
  { value: 'DISPATCHED', label: 'DISPATCHED' },
  { value: 'DELIVERED', label: 'DELIVERED' },
  { value: 'CANCELLED', label: 'CANCELLED' },
];

/** RP-ORD-01: order history, newest first; the status filter lives in the URL. */
export function OrdersPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const status = (params.get('status') ?? '') as '' | OrderStatus;
  const query = useListPortalOrdersInfinite(
    { limit: 20, ...(status ? { status } : {}) },
    { query: pageOptions },
  );
  const reorder = useReorder();
  const rows = flattenPages(query.data);

  const setStatus = (next: string) => {
    const copy = new URLSearchParams(params);
    if (next) copy.set('status', next);
    else copy.delete('status');
    setParams(copy, { replace: true });
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <h1 className="text-2xl font-semibold">{t('portal.orders.title')}</h1>
        <Button asChild variant="outline" size="touch">
          <Link to="/invoices">{t('portal.orders.invoices')}</Link>
        </Button>
      </div>
      <ul
        aria-label={t('portal.orders.filter')}
        className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1"
      >
        {FILTERS.map((filter) => (
          <li key={filter.value || 'all'}>
            <button
              type="button"
              aria-pressed={status === filter.value}
              onClick={() => setStatus(filter.value)}
              className={`min-h-11 rounded-full border px-4 text-sm font-medium whitespace-nowrap ${
                status === filter.value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'bg-background'
              }`}
            >
              {filter.label === 'all' ? t('common.all') : t(`portal.status.${filter.label}`)}
            </button>
          </li>
        ))}
      </ul>
      {reorder.error ? <Alert variant="destructive">{reorder.error}</Alert> : null}
      {query.isPending ? (
        query.fetchStatus === 'paused' ? (
          <OfflineState onRetry={() => void query.refetch()} />
        ) : (
          <PageSkeleton rows={4} />
        )
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={status ? t('portal.orders.noneFiltered') : t('portal.orders.emptyTitle')}
          description={status ? undefined : t('portal.orders.emptyBody')}
          action={
            <Button asChild size="touch">
              <Link to="/catalogue">{t('portal.cart.browse')}</Link>
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-3">
          {rows.map((order) => (
            <li key={order.id}>
              <OrderRow
                order={order}
                reordering={reorder.pendingId === order.id}
                onReorder={() => void reorder.run(order.id)}
              />
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          size="touch"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('common.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}

function OrderRow({
  order,
  onReorder,
  reordering,
}: {
  order: PortalOrderSummary;
  onReorder: () => void;
  reordering: boolean;
}) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const placed = order.submittedAt ?? order.createdAt;
  return (
    <Card>
      <CardContent className="grid gap-3 p-4">
        <Link to={`/orders/${order.id}`} className="grid gap-2 rounded-md focus-visible:outline-2">
          <span className="flex items-start justify-between gap-2">
            <span className="font-semibold" dir="ltr">
              {order.orderNo ?? t('portal.orders.noNumber')}
            </span>
            <OrderStatusChip order={order} />
          </span>
          <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            <span>{display.date(placed)}</span>
            <span className="text-base font-semibold text-foreground">
              {display.money(order.total)}
            </span>
          </span>
        </Link>
        <Button
          type="button"
          variant="outline"
          size="touch"
          loading={reordering}
          disabled={!online}
          onClick={onReorder}
          aria-label={t('portal.orders.reorderNamed', { no: order.orderNo ?? '' })}
        >
          <RotateCcw aria-hidden="true" />
          {t('portal.orders.reorder')}
        </Button>
      </CardContent>
    </Card>
  );
}
