import {
  useListReceivableAdjustmentsInfinite,
  type ListReceivableAdjustmentsParams,
  type ReceivableAdjustment,
} from '@distributor/api-client';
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
import { useFormatters } from '@distributor/ui/i18n';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { RetailerFilter } from '../returns/retailer-filter';
import { ReceivableAdjustmentStatusBadge } from './adjustment-status-badge';
import {
  AdjustmentDecisionDialog,
  RequestAdjustmentDialog,
  type AdjustmentDecision,
} from './receivable-adjustment-dialogs';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

/** FE-7.01: balance adjustment requests and their approval queue. */
export function ReceivableAdjustmentsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], { filters: ['status', 'retailerId'] });
  const { allowed: canApprove = false } = usePermission('receivables.adjust.approve');
  const [requesting, setRequesting] = useState(false);
  const [deciding, setDeciding] = useState<{
    row: ReceivableAdjustment;
    decision: AdjustmentDecision;
  } | null>(null);

  const status = STATUSES.find((value) => value === state.filters.status);
  const queryParams: ListReceivableAdjustmentsParams = {
    limit: 25,
    ...(status ? { status } : {}),
    ...(state.filters.retailerId ? { retailerId: state.filters.retailerId } : {}),
  };
  const query = useListReceivableAdjustmentsInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<ReceivableAdjustment>[] = [
    {
      id: 'created',
      header: t('receivableAdjustments.columns.created'),
      primary: true,
      cell: (row) => formatters.dateTime(row.createdAt),
    },
    {
      id: 'retailer',
      header: t('receivableAdjustments.columns.retailer'),
      cell: (row) => row.retailerName,
    },
    {
      id: 'amount',
      header: t('receivableAdjustments.columns.amount'),
      cell: (row) => (
        <div className="grid">
          <span dir="ltr" className="font-medium">
            {row.amount.amountMinor > 0 ? '+' : ''}
            {formatters.money(row.amount.amountMinor, row.amount.currency)}
          </span>
          <span className="text-xs text-muted-foreground">
            {row.amount.amountMinor > 0
              ? t('receivableAdjustments.effect.increase')
              : t('receivableAdjustments.effect.decrease')}
          </span>
        </div>
      ),
    },
    {
      id: 'reason',
      header: t('receivableAdjustments.columns.reason'),
      cell: (row) => row.reason,
    },
    {
      id: 'requestedBy',
      header: t('receivableAdjustments.columns.requestedBy'),
      hideOnCard: true,
      cell: (row) => row.requestedBy.name,
    },
    {
      id: 'status',
      header: t('receivableAdjustments.columns.status'),
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <ReceivableAdjustmentStatusBadge status={row.status} />
          {row.selfApproved ? (
            <Badge variant="warning">{t('receivableAdjustments.selfApproved')}</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'decided',
      header: t('receivableAdjustments.columns.decided'),
      hideOnCard: true,
      cell: (row) =>
        row.decidedAt ? (
          <div className="grid gap-0.5">
            <span>{row.decidedBy?.name ?? '—'}</span>
            <span className="text-sm text-muted-foreground">
              {formatters.dateTime(row.decidedAt)}
            </span>
          </div>
        ) : (
          '—'
        ),
    },
  ];
  const actions = (row: ReceivableAdjustment): RowAction<ReceivableAdjustment>[] => [
    {
      id: 'approve',
      label: t('receivableAdjustments.actions.approve'),
      hidden: !canApprove || row.status !== 'PENDING',
      onSelect: () => setDeciding({ row, decision: 'approve' }),
    },
    {
      id: 'reject',
      label: t('receivableAdjustments.actions.reject'),
      destructive: true,
      hidden: !canApprove || row.status !== 'PENDING',
      onSelect: () => setDeciding({ row, decision: 'reject' }),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('receivableAdjustments.title')}
        description={t('receivableAdjustments.description')}
        actions={
          <Can permission="receivables.adjust">
            <Button onClick={() => setRequesting(true)}>
              <Plus aria-hidden="true" />
              {t('receivableAdjustments.request.open')}
            </Button>
          </Can>
        }
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('receivableAdjustments.columns.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({
            value,
            label: t(`receivableAdjustments.status.${value}`),
          }))}
        />
        <RetailerFilter
          value={state.filters.retailerId ?? ''}
          onChange={(value) => state.setFilter('retailerId', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('receivableAdjustments.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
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
        rowActions={actions}
        empty={
          <EmptyState
            title={
              state.hasFilters
                ? t('receivableAdjustments.emptyFiltered')
                : t('receivableAdjustments.empty')
            }
          />
        }
      />
      {requesting ? <RequestAdjustmentDialog onClose={() => setRequesting(false)} /> : null}
      {deciding ? (
        <AdjustmentDecisionDialog
          key={`${deciding.row.id}-${deciding.decision}`}
          adjustment={deciding.row}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      ) : null}
    </>
  );
}
