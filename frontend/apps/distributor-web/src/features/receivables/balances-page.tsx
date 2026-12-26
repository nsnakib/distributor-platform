import {
  useListReceivableBalancesInfinite,
  type ListReceivableBalancesParams,
  type ReceivableBalance,
} from '@distributor/api-client';
import {
  Badge,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ExportButton } from '../exports/export-button';
import { useRouteLookup } from '../master/lookups';

/** FE-3.05: what every retailer owes (read only). A positive balance is money the retailer owes. */
export function ReceivableBalancesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const routes = useRouteLookup();
  const state = useListState(useSearchParams(), { filters: ['routeId', 'overLimit'] });
  const params: ListReceivableBalancesParams = {
    limit: 50,
    ...(state.q ? { q: state.q } : {}),
    ...(state.filters.routeId ? { routeId: state.filters.routeId } : {}),
    ...(state.filters.overLimit === 'true' ? { overLimit: true } : {}),
  };
  const query = useListReceivableBalancesInfinite(params, { query: pageOptions });
  const rows = flattenPages(query.data);
  const money = (value: { amountMinor: number; currency: string }) => (
    <span dir="ltr">{formatters.money(value.amountMinor, value.currency)}</span>
  );

  const columns: DataTableColumn<ReceivableBalance>[] = [
    {
      id: 'retailer',
      header: t('receivables.retailer'),
      primary: true,
      cell: (row) => (
        <div className="grid">
          <Link
            to={`/receivables/balances/${row.retailerId}`}
            className="font-medium text-primary underline-offset-4 hover:underline"
          >
            {row.retailerName}
          </Link>
          <span dir="ltr" className="text-xs text-muted-foreground">
            {row.retailerCode}
          </span>
        </div>
      ),
    },
    {
      id: 'route',
      header: t('receivables.route'),
      hideOnCard: true,
      cell: (row) => routes.byId.get(row.routeId)?.name ?? '—',
    },
    {
      id: 'balance',
      header: t('receivables.balance'),
      cell: (row) => (
        <span className="font-medium">
          {money(row.balance)}
          {row.availableCredit && row.availableCredit.amountMinor < 0 ? (
            <Badge variant="warning" className="ms-2">
              <TriangleAlert aria-hidden="true" />
              {t('receivables.overLimit')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    { id: 'open', header: t('receivables.openOrders'), cell: (row) => money(row.openOrdersValue) },
    {
      id: 'limit',
      header: t('receivables.creditLimit'),
      hideOnCard: true,
      cell: (row) => (row.creditLimit ? money(row.creditLimit) : t('receivables.noLimit')),
    },
    {
      id: 'available',
      header: t('receivables.availableCredit'),
      cell: (row) => (row.availableCredit ? money(row.availableCredit) : '—'),
    },
    {
      id: 'lastPayment',
      header: t('receivables.lastPayment'),
      hideOnCard: true,
      cell: (row) =>
        row.lastPaymentAt ? formatters.date(row.lastPaymentAt) : t('receivables.never'),
    },
    {
      id: 'statement',
      header: t('receivables.statement.column'),
      hideOnCard: true,
      cell: (row) => (
        <Link
          to={`/receivables/${row.retailerId}/statement`}
          aria-label={t('receivables.statement.linkFor', { name: row.retailerName })}
          className="text-primary underline-offset-4 hover:underline"
        >
          {t('receivables.statement.link')}
        </Link>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('receivables.title')}
        description={t('receivables.description')}
        actions={<ExportButton type="receivables" />}
      />
      <ListToolbar
        searchLabel={t('receivables.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        {routes.items.length > 0 ? (
          <FilterSelect
            label={t('receivables.route')}
            value={state.filters.routeId ?? ''}
            onChange={(value) => state.setFilter('routeId', value)}
            options={routes.items.map((route) => ({ value: route.id, label: route.name }))}
          />
        ) : null}
        <FilterSelect
          label={t('receivables.limitFilter')}
          value={state.filters.overLimit ?? ''}
          onChange={(value) => state.setFilter('overLimit', value)}
          options={[{ value: 'true', label: t('receivables.overLimitOnly') }]}
        />
      </ListToolbar>
      <DataTable
        caption={t('receivables.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.retailerId}
        getRowLabel={(row) => row.retailerName}
        isLoading={query.isPending}
        error={
          query.isError
            ? { message: describe(query.error), requestId: query.error.requestId }
            : undefined
        }
        onRetry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        isFetchingNextPage={query.isFetchingNextPage}
        onLoadMore={() => void query.fetchNextPage()}
        isRefreshing={query.isFetching && !query.isFetchingNextPage && !query.isPending}
        empty={
          <EmptyState
            title={state.hasFilters ? t('receivables.emptyFiltered') : t('receivables.empty')}
          />
        }
      />
    </>
  );
}
