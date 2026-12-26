import {
  useListReturnsInfinite,
  type ListReturnsParams,
  type Return,
} from '@distributor/api-client';
import {
  CheckboxGroup,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { RetailerFilter } from './retailer-filter';
import {
  creditTotalMinor,
  parseStatusFilter,
  RETURN_SOURCES,
  RETURN_STATUSES,
  sourceOf,
  statusFilterValue,
} from './return-logic';
import { ReturnStatusBadge } from './return-status-badge';

/** FE-6.04: returns of all sources with status (several at once), source and retailer filters. */
export function ReturnsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'source', 'retailerId', 'orderId', 'tripId'],
  });

  const statuses = parseStatusFilter(state.filters.status ?? '');
  const source = sourceOf(state.filters.source);
  const queryParams: ListReturnsParams = {
    limit: 25,
    ...(statuses.length > 0 ? { status: statusFilterValue(statuses) } : {}),
    ...(source ? { source } : {}),
    ...(state.filters.retailerId ? { retailerId: state.filters.retailerId } : {}),
    ...(state.filters.orderId ? { orderId: state.filters.orderId } : {}),
    ...(state.filters.tripId ? { tripId: state.filters.tripId } : {}),
  };
  const query = useListReturnsInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Return>[] = [
    {
      id: 'returnNo',
      header: t('returns.columns.returnNo'),
      primary: true,
      cell: (ret) => (
        <Link
          to={`/returns/${ret.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          <span dir="ltr">{ret.returnNo}</span>
        </Link>
      ),
    },
    { id: 'retailer', header: t('returns.columns.retailer'), cell: (ret) => ret.retailerName },
    {
      id: 'order',
      header: t('returns.columns.order'),
      cell: (ret) => <span dir="ltr">{ret.orderNo}</span>,
    },
    {
      id: 'source',
      header: t('returns.columns.source'),
      hideOnCard: true,
      cell: (ret) => t(`returns.source.${ret.source}`),
    },
    {
      id: 'status',
      header: t('returns.columns.status'),
      cell: (ret) => <ReturnStatusBadge status={ret.status} />,
    },
    {
      id: 'credit',
      header: t('returns.columns.credit'),
      cell: (ret) => (
        <span dir="ltr">{formatters.money(creditTotalMinor(ret.lines), ret.currency)}</span>
      ),
    },
    {
      id: 'requestedAt',
      header: t('returns.columns.requestedAt'),
      cell: (ret) => formatters.dateTime(ret.requestedAt),
    },
  ];
  const actions = (): RowAction<Return>[] => [
    {
      id: 'open',
      label: t('returns.open'),
      onSelect: (ret) => void navigate(`/returns/${ret.id}`),
    },
  ];

  return (
    <>
      <PageHeader title={t('returns.title')} description={t('returns.description')} />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <CheckboxGroup
          legend={t('returns.filters.status')}
          layout="inline"
          options={RETURN_STATUSES.map((value) => ({
            value,
            label: t(`returns.status.${value}`),
          }))}
          value={statuses}
          onChange={(next) => state.setFilter('status', statusFilterValue(next))}
        />
        <FilterSelect
          label={t('returns.filters.source')}
          value={source ?? ''}
          onChange={(value) => state.setFilter('source', value)}
          options={RETURN_SOURCES.map((value) => ({
            value,
            label: t(`returns.source.${value}`),
          }))}
        />
        <RetailerFilter
          value={state.filters.retailerId ?? ''}
          onChange={(value) => state.setFilter('retailerId', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('returns.title')}
        columns={columns}
        rows={rows}
        getRowId={(ret) => ret.id}
        getRowLabel={(ret) => ret.returnNo}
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
        rowActions={actions}
        empty={
          <EmptyState
            title={state.hasFilters ? t('returns.emptyFiltered') : t('returns.empty')}
            description={state.hasFilters ? undefined : t('returns.emptyBody')}
          />
        }
      />
    </>
  );
}
