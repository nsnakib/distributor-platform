import {
  useListRetailersInfinite,
  type Retailer,
  type RetailerStatus,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { Plus, Upload } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useTenantMoney } from '../../lib/tenant-money';
import { usePriceListLookup, useRouteLookup } from './lookups';
import { StatusBadge } from './status-badge';

const STATUSES: RetailerStatus[] = ['ACTIVE', 'BLOCKED', 'ARCHIVED'];

/** DW-MD-07: retailers. Sales reps only receive the retailers on their routes (server-side). */
export function RetailersPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const money = useTenantMoney();
  const routes = useRouteLookup();
  const priceLists = usePriceListLookup();
  const { allowed: canManage = false } = usePermission('retailers.manage');
  const { allowed: canImport = false } = usePermission('imports.catalogue');
  const state = useListState(useSearchParams(), {
    filters: ['routeId', 'priceListId', 'status'],
    defaultSort: 'name',
  });

  const status = state.filters.status ?? '';
  const query = useListRetailersInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.routeId ? { routeId: state.filters.routeId } : {}),
      ...(state.filters.priceListId ? { priceListId: state.filters.priceListId } : {}),
      ...(status ? { status } : {}),
      ...(status.includes('ARCHIVED') ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const creditText = (retailer: Retailer): string => {
    if (retailer.creditLimitMinor === null || retailer.creditLimitMinor === undefined) {
      return t('retailers.credit.noLimitShort');
    }
    if (retailer.creditLimitMinor === 0) return t('retailers.credit.cashOnlyShort');
    return money.format(retailer.creditLimitMinor);
  };

  const columns: DataTableColumn<Retailer>[] = [
    {
      id: 'code',
      header: t('retailers.code'),
      sortField: 'code',
      cell: (r) => <span dir="ltr">{r.code}</span>,
    },
    {
      id: 'name',
      header: t('retailers.name'),
      primary: true,
      sortField: 'name',
      cell: (r) => (
        <Link
          to={`/master/retailers/${r.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {r.name}
        </Link>
      ),
    },
    { id: 'owner', header: t('retailers.ownerName'), cell: (r) => r.ownerName ?? '—' },
    {
      id: 'phone',
      header: t('retailers.phone'),
      cell: (r) => <span dir="ltr">{r.phone ?? '—'}</span>,
    },
    {
      id: 'route',
      header: t('retailers.route'),
      cell: (r) => routes.byId.get(r.routeId)?.name ?? '—',
    },
    {
      id: 'priceList',
      header: t('retailers.priceList'),
      cell: (r) =>
        r.priceListId
          ? (priceLists.byId.get(r.priceListId)?.name ?? '—')
          : t('retailers.credit.defaultPriceList'),
    },
    { id: 'credit', header: t('retailers.creditLimit'), cell: (r) => creditText(r) },
    { id: 'status', header: t('master.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const actions = (): RowAction<Retailer>[] => [
    {
      id: 'open',
      label: canManage ? t('common.edit') : t('common.view'),
      onSelect: (r) => void navigate(`/master/retailers/${r.id}`),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('retailers.title')}
        description={t('retailers.description')}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link to="/master/imports?upload=RETAILERS">
                  <Upload aria-hidden="true" />
                  {t('retailers.import')}
                </Link>
              </Button>
            ) : null}
            <Can permission="retailers.manage">
              <Button asChild>
                <Link to="/master/retailers/new">
                  <Plus aria-hidden="true" />
                  {t('retailers.new')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <ListToolbar
        searchLabel={t('retailers.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('retailers.route')}
          value={state.filters.routeId ?? ''}
          onChange={(value) => state.setFilter('routeId', value)}
          options={routes.items.map((r) => ({ value: r.id, label: r.name }))}
        />
        <FilterSelect
          label={t('retailers.priceList')}
          value={state.filters.priceListId ?? ''}
          onChange={(value) => state.setFilter('priceListId', value)}
          options={priceLists.items.map((p) => ({ value: p.id, label: p.name }))}
        />
        <FilterSelect
          label={t('master.status')}
          value={status}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({ value, label: t(`status.${value}`) }))}
        />
      </ListToolbar>
      <DataTable
        caption={t('retailers.title')}
        columns={columns}
        rows={rows}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.name}
        sort={state.sort}
        onSortChange={state.setSort}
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
            title={state.hasFilters ? t('retailers.emptyFiltered') : t('retailers.empty')}
            description={state.hasFilters ? undefined : t('retailers.emptyBody')}
          />
        }
      />
    </>
  );
}
