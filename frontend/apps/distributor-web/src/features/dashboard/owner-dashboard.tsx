import { useGetDashboardSummary, type DashboardSummary } from '@distributor/api-client';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  FilterSelect,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { RefreshCw } from 'lucide-react';
import { lazy, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { usePermissions } from '../../auth/use-permission';
import { useWarehouseLookup } from '../master/lookups';
import { DASHBOARD_REFRESH_MS, PENDING_WORK } from './dashboard-config';

// The chart is its own chunk: it only loads once there is data to draw.
const OrdersByStatusChart = lazy(() => import('./orders-by-status-chart'));

function Tile({
  label,
  value,
  detail,
  to,
  id,
}: {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  to?: string | undefined;
  id: string;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={`relative rounded-lg border bg-card p-4 ${to ? 'focus-within:outline-2 focus-within:outline-ring hover:bg-accent' : ''}`}
    >
      <dl className="grid gap-0.5">
        <dt className="text-sm text-muted-foreground">{label}</dt>
        <dd className="text-2xl font-semibold" data-testid={`kpi-${id}`}>
          {value}
        </dd>
        {detail ? <dd className="text-xs text-muted-foreground">{detail}</dd> : null}
      </dl>
      {to ? (
        <Link to={to} className="absolute inset-0 rounded-lg outline-none">
          <span className="sr-only">{t('dashboard.open', { name: label })}</span>
        </Link>
      ) : null}
    </div>
  );
}

function Kpis({ data }: { data: DashboardSummary }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  const link = (permission: string, to: string) => (permissions.has(permission) ? to : undefined);
  const n = (value: number) => formatters.number(value);
  const money = (value: { amountMinor: number; currency: string }) => (
    <span dir="ltr">{formatters.money(value.amountMinor, value.currency)}</span>
  );
  return (
    <section aria-labelledby="kpi-heading" className="grid gap-3">
      <h2 id="kpi-heading" className="sr-only">
        {t('dashboard.kpis')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          id="ordersToday"
          label={t('dashboard.ordersToday')}
          value={n(data.throughput.ordersToday)}
          to={link('orders.read', '/orders')}
        />
        <Tile
          id="deliveredToday"
          label={t('dashboard.deliveredToday')}
          value={n(data.throughput.deliveredToday)}
          to={link('orders.read', '/orders?status=DELIVERED')}
        />
        <Tile
          id="onHold"
          label={t('dashboard.onHold')}
          value={n(data.onHold)}
          to={link('orders.read', '/orders?status=ON_HOLD')}
        />
        <Tile
          id="openDiscrepancies"
          label={t('dashboard.openDiscrepancies')}
          value={n(data.openDiscrepancies)}
          to={link('discrepancies.read', '/discrepancies?status=OPEN')}
        />
        <Tile
          id="outstanding"
          label={t('dashboard.outstanding')}
          value={money(data.receivables.totalOutstanding)}
          detail={t('dashboard.retailersOwing', { count: data.receivables.retailersOwing })}
          to={link('receivables.read', '/receivables/balances')}
        />
        <Tile
          id="overLimit"
          label={t('dashboard.overLimit')}
          value={n(data.receivables.retailersOverLimit)}
          to={link('receivables.read', '/receivables/balances?overLimit=true')}
        />
        <Tile
          id="paymentsToVerify"
          label={t('dashboard.paymentsToVerify')}
          value={n(data.receivables.pendingPayments)}
          detail={money(data.receivables.pendingPaymentsAmount)}
          to={link('receivables.read', '/payments?status=PENDING_VERIFICATION')}
        />
      </div>
    </section>
  );
}

function PendingWork({ data }: { data: DashboardSummary }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.pendingWork')}</CardTitle>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2">
          {PENDING_WORK.map((item) => {
            const count = data.pendingWork[item.key] ?? 0;
            const label = t(`dashboard.pending.${item.key}`);
            return (
              <li key={item.key} className="flex items-center justify-between gap-3 text-sm">
                {permissions.has(item.permission) ? (
                  <Link to={item.to} className="text-primary underline-offset-4 hover:underline">
                    {label}
                  </Link>
                ) : (
                  <span>{label}</span>
                )}
                <span className="font-semibold" data-testid={`pending-${item.key}`}>
                  {formatters.number(count)}
                </span>
              </li>
            );
          })}
        </ul>
      </CardContent>
    </Card>
  );
}

function LowStock({ data }: { data: DashboardSummary }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const warehouses = useWarehouseLookup();
  const { permissions } = usePermissions();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('dashboard.lowStock')}</CardTitle>
      </CardHeader>
      <CardContent>
        {data.lowStock.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('dashboard.lowStockEmpty')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">{t('dashboard.lowStock')}</caption>
              <thead>
                <tr className="text-start text-muted-foreground">
                  <th scope="col" className="py-1 pe-3 text-start font-medium">
                    {t('dashboard.product')}
                  </th>
                  <th scope="col" className="py-1 pe-3 text-start font-medium">
                    {t('dashboard.warehouse')}
                  </th>
                  <th scope="col" className="py-1 pe-3 text-end font-medium">
                    {t('dashboard.onHand')}
                  </th>
                  <th scope="col" className="py-1 pe-3 text-end font-medium">
                    {t('dashboard.reserved')}
                  </th>
                  <th scope="col" className="py-1 text-end font-medium">
                    {t('dashboard.available')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.lowStock.map((item) => (
                  <tr key={`${item.warehouseId}-${item.productId}`} className="border-t">
                    <th scope="row" className="py-1.5 pe-3 text-start font-normal">
                      {permissions.has('stock.read') ? (
                        <Link
                          to={`/stock?q=${encodeURIComponent(item.sku)}&warehouseId=${item.warehouseId}`}
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {item.name}
                        </Link>
                      ) : (
                        item.name
                      )}{' '}
                      <span dir="ltr" className="text-xs text-muted-foreground">
                        {item.sku}
                      </span>
                    </th>
                    <td className="py-1.5 pe-3">
                      {warehouses.byId.get(item.warehouseId)?.name ?? '—'}
                    </td>
                    <td className="py-1.5 pe-3 text-end" dir="ltr">
                      {formatters.number(item.onHand)}
                    </td>
                    <td className="py-1.5 pe-3 text-end" dir="ltr">
                      {formatters.number(item.reserved)}
                    </td>
                    <td className="py-1.5 text-end font-semibold" dir="ltr">
                      {formatters.number(item.available)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * FE-7.03: the owner's home. KPI tiles, orders by status (lazy chart), pending work and low
 * stock from one cached call (the API caches 60 s), refreshed every minute. The warehouse filter
 * lives in the URL.
 */
export function OwnerDashboard() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const warehouses = useWarehouseLookup();
  const [params, setParams] = useSearchParams();
  const warehouseId = params.get('warehouseId') ?? '';
  const query = useGetDashboardSummary<DashboardSummary>(warehouseId ? { warehouseId } : {}, {
    query: {
      select: (response) => response.data,
      refetchInterval: DASHBOARD_REFRESH_MS,
    },
  });
  const setWarehouse = (value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set('warehouseId', value);
    else next.delete('warehouseId');
    setParams(next, { replace: true });
  };

  return (
    <section aria-labelledby="dashboard-heading" className="mb-8 grid gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="dashboard-heading" className="text-lg font-semibold">
          {t('dashboard.title')}
        </h2>
        <div className="flex flex-wrap items-end gap-3">
          {warehouses.items.length > 0 ? (
            <FilterSelect
              label={t('dashboard.warehouse')}
              allLabel={t('dashboard.allWarehouses')}
              value={warehouseId}
              onChange={setWarehouse}
              options={warehouses.items
                .filter((warehouse) => warehouse.status === 'ACTIVE')
                .map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))}
            />
          ) : null}
          <Button
            variant="outline"
            loading={query.isFetching && !query.isPending}
            onClick={() => void query.refetch()}
          >
            <RefreshCw aria-hidden="true" />
            {t('dashboard.refresh')}
          </Button>
        </div>
      </div>
      {query.isPending ? <PageSkeleton rows={3} label={t('dashboard.loading')} /> : null}
      {query.isError ? (
        <ErrorState
          message={describe(query.error)}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess ? (
        <>
          <p className="text-sm text-muted-foreground">
            {t('dashboard.updated', {
              date: formatters.date(query.data.businessDate),
              time: formatters.dateTime(query.data.generatedAt),
            })}
          </p>
          <Kpis data={query.data} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>{t('dashboard.ordersByStatus')}</CardTitle>
              </CardHeader>
              <CardContent>
                {query.data.ordersByStatus.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('dashboard.noOrders')}</p>
                ) : (
                  <Suspense
                    fallback={<PageSkeleton rows={3} label={t('dashboard.loadingChart')} />}
                  >
                    <OrdersByStatusChart slices={query.data.ordersByStatus} />
                  </Suspense>
                )}
              </CardContent>
            </Card>
            <PendingWork data={query.data} />
          </div>
          <LowStock data={query.data} />
        </>
      ) : null}
    </section>
  );
}
