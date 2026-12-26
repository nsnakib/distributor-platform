import { useListRoutesInfinite, type Route } from '@distributor/api-client';
import {
  Badge,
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
import { ArchivedFilter } from './archived-filter';
import { useWarehouseLookup } from './lookups';
import { StatusBadge } from './status-badge';
import { useWeekdays } from './weekdays';

/** DW-MD-05: routes (beats) with warehouse, visit days and status. */
export function RoutesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const weekdays = useWeekdays();
  const warehouses = useWarehouseLookup();
  const { allowed: canManage = false } = usePermission('routes.manage');
  const { allowed: canImport = false } = usePermission('imports.catalogue');
  const state = useListState(useSearchParams(), {
    filters: ['warehouseId', 'visitDay', 'includeArchived'],
    defaultSort: 'code',
  });

  const visitDay = Number(state.filters.visitDay);
  const query = useListRoutesInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.warehouseId ? { warehouseId: state.filters.warehouseId } : {}),
      ...(visitDay >= 1 && visitDay <= 7 ? { visitDay } : {}),
      ...(state.filters.includeArchived === 'true' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Route>[] = [
    {
      id: 'code',
      header: t('routes.code'),
      sortField: 'code',
      cell: (r) => <span dir="ltr">{r.code}</span>,
    },
    {
      id: 'name',
      header: t('routes.name'),
      primary: true,
      sortField: 'name',
      cell: (r) => (
        <Link
          to={`/master/routes/${r.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {r.name}
        </Link>
      ),
    },
    {
      id: 'warehouse',
      header: t('routes.warehouse'),
      cell: (r) => warehouses.byId.get(r.warehouseId)?.name ?? '—',
    },
    {
      id: 'days',
      header: t('routes.visitDays'),
      cell: (r) =>
        (r.visitWeekdays ?? []).length === 0 ? (
          '—'
        ) : (
          <span className="flex flex-wrap gap-1">
            {weekdays
              .filter((day) => r.visitWeekdays?.includes(Number(day.value)))
              .map((day) => (
                <Badge key={day.value} variant="outline">
                  {day.short}
                </Badge>
              ))}
          </span>
        ),
    },
    { id: 'status', header: t('master.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const actions = (): RowAction<Route>[] => [
    {
      id: 'open',
      label: canManage ? t('common.edit') : t('common.view'),
      onSelect: (r) => void navigate(`/master/routes/${r.id}`),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('routes.title')}
        description={t('routes.description')}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link to="/master/imports?upload=ROUTES">
                  <Upload aria-hidden="true" />
                  {t('routes.import')}
                </Link>
              </Button>
            ) : null}
            <Can permission="routes.manage">
              <Button asChild>
                <Link to="/master/routes/new">
                  <Plus aria-hidden="true" />
                  {t('routes.new')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <ListToolbar
        searchLabel={t('routes.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('routes.warehouse')}
          value={state.filters.warehouseId ?? ''}
          onChange={(value) => state.setFilter('warehouseId', value)}
          options={warehouses.items
            .filter((w) => w.status === 'ACTIVE')
            .map((w) => ({ value: w.id, label: w.name }))}
        />
        <FilterSelect
          label={t('routes.visitDay')}
          value={state.filters.visitDay ?? ''}
          onChange={(value) => state.setFilter('visitDay', value)}
          options={weekdays.map((day) => ({ value: day.value, label: day.long }))}
        />
        <ArchivedFilter
          value={state.filters.includeArchived ?? ''}
          onChange={(value) => state.setFilter('includeArchived', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('routes.title')}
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
        rowActions={actions}
        empty={
          <EmptyState title={state.hasFilters ? t('routes.emptyFiltered') : t('routes.empty')} />
        }
      />
    </>
  );
}
