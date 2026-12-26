import {
  useListPickTasksInfinite,
  type ListPickTasksParams,
  type PickTaskStatus,
  type PickTaskSummary,
} from '@distributor/api-client';
import {
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  Tabs,
  TabsList,
  TabsTrigger,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useRouteLookup } from '../master/lookups';
import { PersonName } from '../stock/people';
import { useUserNames } from '../stock/use-user-names';
import { useActiveWarehouses } from '../stock/warehouse-options';
import { AssignDialog } from './assign-dialog';
import { PickStatusBadge } from './pick-status-badge';

/** The tabs of the work queue; a cancelled task is only reached from its order. */
const QUEUE_STATUSES: readonly PickTaskStatus[] = ['PENDING', 'IN_PROGRESS', 'COMPLETED'] as const;

/** FE-5.01: the warehouse work queue, oldest task first (the API orders by creation time). */
export function PickQueuePage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'assigneeId', 'warehouseId', 'routeId'],
  });
  const warehouses = useActiveWarehouses();
  const routes = useRouteLookup();
  const names = useUserNames();
  const { allowed: canAssign = false } = usePermission('picking.assign');
  const [assigning, setAssigning] = useState<PickTaskSummary | null>(null);

  const status = QUEUE_STATUSES.find((value) => value === state.filters.status) ?? 'PENDING';
  const queryParams: ListPickTasksParams = {
    limit: 25,
    status,
    ...(state.filters.assigneeId === 'me' ? { assigneeId: 'me' } : {}),
    ...(state.filters.warehouseId ? { warehouseId: state.filters.warehouseId } : {}),
    ...(state.filters.routeId ? { routeId: state.filters.routeId } : {}),
  };
  const query = useListPickTasksInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);
  // The tab is not a filter the person can clear, so only the other filters count.
  const hasFilters = ['assigneeId', 'warehouseId', 'routeId'].some(
    (name) => (state.filters[name] ?? '') !== '',
  );

  const columns: DataTableColumn<PickTaskSummary>[] = [
    {
      id: 'order',
      header: t('picking.columns.order'),
      primary: true,
      cell: (task) => (
        <Link
          to={`/pick-tasks/${task.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          <span dir="ltr">{task.orderNo}</span>
        </Link>
      ),
    },
    { id: 'retailer', header: t('picking.columns.retailer'), cell: (task) => task.retailerName },
    { id: 'route', header: t('picking.columns.route'), cell: (task) => task.routeName },
    {
      id: 'status',
      header: t('picking.columns.status'),
      cell: (task) => <PickStatusBadge status={task.status} />,
    },
    {
      id: 'progress',
      header: t('picking.columns.progress'),
      cell: (task) =>
        t('picking.progress', {
          recorded: formatters.number(task.linesRecorded),
          total: formatters.number(task.lineCount),
        }),
    },
    {
      id: 'assignee',
      header: t('picking.columns.assignee'),
      hideOnCard: true,
      cell: (task) =>
        task.assigneeId ? (
          <PersonName userId={task.assigneeId} names={names} />
        ) : (
          <span className="text-muted-foreground">{t('picking.unassigned')}</span>
        ),
    },
  ];
  const actions = (task: PickTaskSummary): RowAction<PickTaskSummary>[] => [
    {
      id: 'open',
      label: t('picking.open'),
      onSelect: () => void navigate(`/pick-tasks/${task.id}`),
    },
    {
      id: 'assign',
      label: t('picking.assign.action'),
      hidden: !canAssign || (task.status !== 'PENDING' && task.status !== 'IN_PROGRESS'),
      onSelect: () => setAssigning(task),
    },
  ];

  return (
    <>
      <PageHeader title={t('picking.queue.title')} description={t('picking.queue.description')} />
      <div className="mb-4 overflow-x-auto" data-testid="status-tabs">
        <Tabs value={status} onValueChange={(value) => state.setFilter('status', value)}>
          <TabsList className="w-max min-w-full" aria-label={t('picking.queue.tabsLabel')}>
            {QUEUE_STATUSES.map((value) => (
              <TabsTrigger key={value} value={value} panel={false}>
                {t(`picking.status.${value}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <ListToolbar
        hasFilters={hasFilters}
        onClear={() => setParams(statusOnly(params, status), { replace: true })}
      >
        <FilterSelect
          label={t('picking.filters.assignee')}
          value={state.filters.assigneeId ?? ''}
          onChange={(value) => state.setFilter('assigneeId', value)}
          options={[{ value: 'me', label: t('picking.filters.mine') }]}
        />
        {warehouses.options.length > 0 ? (
          <FilterSelect
            label={t('picking.filters.warehouse')}
            value={state.filters.warehouseId ?? ''}
            onChange={(value) => state.setFilter('warehouseId', value)}
            options={warehouses.options}
          />
        ) : null}
        {routes.items.length > 0 ? (
          <FilterSelect
            label={t('picking.filters.route')}
            value={state.filters.routeId ?? ''}
            onChange={(value) => state.setFilter('routeId', value)}
            options={routes.items.map((route) => ({ value: route.id, label: route.name }))}
          />
        ) : null}
      </ListToolbar>
      <DataTable
        caption={t('picking.queue.title')}
        columns={columns}
        rows={rows}
        getRowId={(task) => task.id}
        getRowLabel={(task) => task.orderNo}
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
            title={
              hasFilters ? t('picking.queue.emptyFiltered') : t(`picking.queue.empty.${status}`)
            }
          />
        }
      />
      {assigning ? (
        <AssignDialog
          key={assigning.id}
          task={assigning}
          open
          onOpenChange={(open) => (open ? undefined : setAssigning(null))}
        />
      ) : null}
    </>
  );
}

/** The URL with only the tab kept (the filters are cleared). */
const statusOnly = (params: URLSearchParams, status: PickTaskStatus): URLSearchParams => {
  const next = new URLSearchParams();
  if (params.get('status')) next.set('status', status);
  return next;
};
