import {
  AdjustmentStatus,
  useListStockAdjustmentsInfinite,
  type StockAdjustment,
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
import { AdjustmentRequestSheet } from './adjustment-request-sheet';
import { DecisionDialog, type Decision } from './adjustment-dialogs';
import { AdjustmentStatusBadge } from './adjustment-status-badge';
import { PersonName } from './people';
import { useUserNames } from './use-user-names';
import { BaseQuantity, DateTimeText, ProductLabel, QuantityBreakdown } from './product-info';
import { useActiveWarehouses } from './warehouse-options';

const STATUSES = Object.values(AdjustmentStatus);

/** DW-ST-04/05: adjustment requests and the approval queue (FE-4.02). */
export function StockAdjustmentsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], { filters: ['status', 'warehouseId'] });
  const warehouses = useActiveWarehouses();
  const names = useUserNames();
  const { allowed: canRequest = false } = usePermission('stock.adjust.request');
  const { allowed: canApprove = false } = usePermission('stock.adjust.approve');
  const [deciding, setDeciding] = useState<{ row: StockAdjustment; decision: Decision } | null>(
    null,
  );

  const status = STATUSES.find((value) => value === state.filters.status);
  const query = useListStockAdjustmentsInfinite(
    {
      limit: 25,
      ...(status ? { status } : {}),
      ...(state.filters.warehouseId ? { warehouseId: state.filters.warehouseId } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  // The request sheet is driven by the URL so the overview can open it for a product.
  const sheetOpen = params.get('new') === '1' && canRequest;
  const closeSheet = () => {
    const next = new URLSearchParams(params);
    for (const key of ['new', 'adjustProductId', 'adjustWarehouseId']) next.delete(key);
    setParams(next, { replace: true });
  };
  const openSheet = () => {
    const next = new URLSearchParams(params);
    next.set('new', '1');
    setParams(next, { replace: true });
  };

  const columns: DataTableColumn<StockAdjustment>[] = [
    {
      id: 'when',
      header: t('stock.adjustments.requestedAt'),
      primary: true,
      cell: (row) => <DateTimeText value={row.createdAt} />,
    },
    {
      id: 'product',
      header: t('stock.adjustments.product'),
      cell: (row) => <ProductLabel productId={row.productId} />,
    },
    {
      id: 'warehouse',
      header: t('stock.adjustments.warehouse'),
      hideOnCard: true,
      cell: (row) => warehouses.byId.get(row.warehouseId)?.name ?? '—',
    },
    {
      id: 'change',
      header: t('stock.adjustments.change'),
      className: 'text-end',
      cell: (row) => {
        const signed = row.direction === 'OUT' ? -row.quantityBase : row.quantityBase;
        return (
          <div className="grid justify-items-end">
            <BaseQuantity value={signed} signed />
            <QuantityBreakdown productId={row.productId} quantityBase={signed} />
          </div>
        );
      },
    },
    {
      id: 'reason',
      header: t('stock.adjustments.reason'),
      cell: (row) => (
        <div className="grid gap-0.5">
          <span>{t(`stock.reasons.${row.reason}`)}</span>
          {row.note ? <span className="text-sm text-muted-foreground">{row.note}</span> : null}
          {row.systemQty !== null && row.countedQty !== null ? (
            <span className="text-sm text-muted-foreground">
              {t('stock.adjustments.countDetail', {
                system: formatters.number(row.systemQty),
                counted: formatters.number(row.countedQty),
              })}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: 'requestedBy',
      header: t('stock.adjustments.requestedBy'),
      hideOnCard: true,
      cell: (row) => <PersonName userId={row.requestedBy} names={names} />,
    },
    {
      id: 'status',
      header: t('stock.adjustments.status'),
      cell: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <AdjustmentStatusBadge status={row.status} />
          {row.selfApproved ? (
            <Badge variant="outline">{t('stock.adjustments.selfApproved')}</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'decided',
      header: t('stock.adjustments.decided'),
      hideOnCard: true,
      cell: (row) =>
        row.decidedAt ? (
          <div className="grid gap-0.5">
            <PersonName userId={row.decidedBy} names={names} />
            <span className="text-sm text-muted-foreground">
              <DateTimeText value={row.decidedAt} />
            </span>
          </div>
        ) : (
          '—'
        ),
    },
  ];

  const actions = (row: StockAdjustment): RowAction<StockAdjustment>[] => [
    {
      id: 'approve',
      label: t('stock.adjustments.approve'),
      hidden: !canApprove || row.status !== 'PENDING',
      onSelect: () => setDeciding({ row, decision: 'approve' }),
    },
    {
      id: 'reject',
      label: t('stock.adjustments.reject'),
      destructive: true,
      hidden: !canApprove || row.status !== 'PENDING',
      onSelect: () => setDeciding({ row, decision: 'reject' }),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('stock.adjustments.title')}
        description={t('stock.adjustments.description')}
        actions={
          <Can permission="stock.adjust.request">
            <Button onClick={openSheet}>
              <Plus aria-hidden="true" />
              {t('stock.adjustments.request')}
            </Button>
          </Can>
        }
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('stock.adjustments.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({
            value,
            label: t(`stock.adjustmentStatus.${value}`),
          }))}
        />
        <FilterSelect
          label={t('stock.adjustments.warehouse')}
          value={state.filters.warehouseId ?? ''}
          onChange={(value) => state.setFilter('warehouseId', value)}
          options={warehouses.options}
        />
      </ListToolbar>
      <DataTable
        caption={t('stock.adjustments.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getRowLabel={(row) => t(`stock.reasons.${row.reason}`)}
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
              state.hasFilters ? t('stock.adjustments.emptyFiltered') : t('stock.adjustments.empty')
            }
          />
        }
      />
      {sheetOpen ? (
        <AdjustmentRequestSheet
          prefill={{
            warehouseId: params.get('adjustWarehouseId') ?? undefined,
            productId: params.get('adjustProductId') ?? undefined,
          }}
          onClose={closeSheet}
        />
      ) : null}
      {deciding ? (
        <DecisionDialog
          key={`${deciding.row.id}-${deciding.decision}`}
          adjustment={deciding.row}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      ) : null}
    </>
  );
}
