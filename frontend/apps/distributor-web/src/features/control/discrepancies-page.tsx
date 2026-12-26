import {
  useListDiscrepanciesInfinite,
  type Discrepancy,
  type ListDiscrepanciesParams,
} from '@distributor/api-client';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  Input,
  ListToolbar,
  SideSheet,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { CircleCheck, TriangleAlert } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { usePermission, usePermissions } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useWarehouseLookup } from '../master/lookups';
import { ProductPicker } from '../master/product-picker';
import { dayBoundary } from '../stock/day-boundary';
import { useProductInfo } from '../stock/use-product-info';
import { DISCREPANCY_STATUSES, DISCREPANCY_TYPES, referenceLink } from './discrepancy-types';
import { ResolveDiscrepancyDialog } from './resolve-discrepancy-dialog';

function StatusBadge({ status }: { status: Discrepancy['status'] }) {
  const { t } = useTranslation();
  return status === 'OPEN' ? (
    <Badge variant="warning" data-state={status}>
      <TriangleAlert aria-hidden="true" />
      {t('control.discrepancies.status.OPEN')}
    </Badge>
  ) : (
    <Badge variant="success" data-state={status}>
      <CircleCheck aria-hidden="true" />
      {t('control.discrepancies.status.RESOLVED')}
    </Badge>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/** The drawer: everything about one discrepancy and the record it points at. */
function DetailDrawer({
  discrepancy,
  onClose,
  onResolve,
}: {
  discrepancy: Discrepancy;
  onClose: () => void;
  onResolve: () => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  const { allowed: canResolve = false } = usePermission('discrepancies.resolve');
  const link = referenceLink(discrepancy.refType, discrepancy.refId);
  return (
    <SideSheet
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t(`control.discrepancies.type.${discrepancy.type}`)}
      description={t('control.discrepancies.detail')}
      footer={
        discrepancy.status === 'OPEN' && canResolve ? (
          <Button onClick={onResolve}>{t('control.discrepancies.resolve')}</Button>
        ) : undefined
      }
    >
      <dl className="grid gap-4 pb-4">
        <DetailRow label={t('control.discrepancies.columns.status')}>
          <StatusBadge status={discrepancy.status} />
        </DetailRow>
        <DetailRow label={t('control.discrepancies.reason')}>{discrepancy.reason}</DetailRow>
        <DetailRow label={t('control.discrepancies.columns.warehouse')}>
          {discrepancy.warehouse?.name ?? '—'}
        </DetailRow>
        <DetailRow label={t('control.discrepancies.columns.product')}>
          {discrepancy.product ? (
            <Link
              className="text-primary underline-offset-4 hover:underline"
              to={`/stock/movements?productId=${discrepancy.product.id}`}
            >
              {discrepancy.product.name}{' '}
              <span dir="ltr" className="text-muted-foreground">
                {discrepancy.product.sku}
              </span>
            </Link>
          ) : (
            '—'
          )}
        </DetailRow>
        <DetailRow label={t('control.discrepancies.columns.quantity')}>
          {discrepancy.qtyBase === null ? (
            '—'
          ) : (
            <span dir="ltr">{formatters.number(discrepancy.qtyBase)}</span>
          )}
        </DetailRow>
        <DetailRow label={t('control.discrepancies.reference')}>
          {discrepancy.refType ? (
            link && permissions.has(link.permission) ? (
              <Link className="text-primary underline-offset-4 hover:underline" to={link.to}>
                {t('control.discrepancies.openReference', {
                  type: t(`control.discrepancies.refType.${discrepancy.refType}`, {
                    defaultValue: discrepancy.refType,
                  }),
                })}
              </Link>
            ) : (
              t(`control.discrepancies.refType.${discrepancy.refType}`, {
                defaultValue: discrepancy.refType,
              })
            )
          ) : (
            '—'
          )}
        </DetailRow>
        <DetailRow label={t('control.discrepancies.columns.created')}>
          {formatters.dateTime(discrepancy.createdAt)}
        </DetailRow>
        {discrepancy.status === 'RESOLVED' ? (
          <>
            <DetailRow label={t('control.discrepancies.resolution')}>
              {discrepancy.resolution
                ? t(`control.discrepancies.resolutions.${discrepancy.resolution}`)
                : '—'}
            </DetailRow>
            <DetailRow label={t('control.discrepancies.note')}>
              {discrepancy.resolutionNote ?? '—'}
            </DetailRow>
            <DetailRow label={t('control.discrepancies.resolvedBy')}>
              {discrepancy.resolvedBy?.name ?? '—'}
              {discrepancy.resolvedAt ? ` · ${formatters.dateTime(discrepancy.resolvedAt)}` : ''}
            </DetailRow>
          </>
        ) : null}
      </dl>
    </SideSheet>
  );
}

/** FE-7.02: stock and delivery discrepancies with filters in the URL, a detail drawer and Resolve. */
export function DiscrepanciesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const warehouses = useWarehouseLookup();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'type', 'warehouseId', 'productId', 'createdFrom', 'createdTo'],
  });
  const { allowed: canResolve = false } = usePermission('discrepancies.resolve');
  const { allowed: canBrowseProducts = false } = usePermission('catalogue.read');
  const [selected, setSelected] = useState<Discrepancy | null>(null);
  const [resolving, setResolving] = useState<Discrepancy | null>(null);
  const { productId, warehouseId, createdFrom, createdTo } = state.filters;
  const product = useProductInfo(productId === '' ? undefined : productId);

  const status = DISCREPANCY_STATUSES.find((value) => value === state.filters.status);
  const type = DISCREPANCY_TYPES.find((value) => value === state.filters.type);
  const from = createdFrom ? dayBoundary(createdFrom, false) : undefined;
  const to = createdTo ? dayBoundary(createdTo, true) : undefined;
  const queryParams: ListDiscrepanciesParams = {
    limit: 25,
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
    ...(warehouseId ? { warehouseId } : {}),
    ...(productId ? { productId } : {}),
    ...(from ? { createdFrom: from } : {}),
    ...(to ? { createdTo: to } : {}),
  };
  const query = useListDiscrepanciesInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Discrepancy>[] = [
    {
      id: 'type',
      header: t('control.discrepancies.columns.type'),
      primary: true,
      cell: (row) => (
        <Button
          variant="link"
          className="h-auto p-0 font-medium"
          aria-label={t('control.discrepancies.openFor', {
            type: t(`control.discrepancies.type.${row.type}`),
            name: row.product?.name ?? row.reason,
          })}
          onClick={() => setSelected(row)}
        >
          {t(`control.discrepancies.type.${row.type}`)}
        </Button>
      ),
    },
    {
      id: 'product',
      header: t('control.discrepancies.columns.product'),
      cell: (row) =>
        row.product ? (
          <div className="grid">
            <span>{row.product.name}</span>
            <span dir="ltr" className="text-xs text-muted-foreground">
              {row.product.sku}
            </span>
          </div>
        ) : (
          '—'
        ),
    },
    {
      id: 'warehouse',
      header: t('control.discrepancies.columns.warehouse'),
      hideOnCard: true,
      cell: (row) => row.warehouse?.name ?? '—',
    },
    {
      id: 'quantity',
      header: t('control.discrepancies.columns.quantity'),
      className: 'text-end',
      cell: (row) =>
        row.qtyBase === null ? '—' : <span dir="ltr">{formatters.number(row.qtyBase)}</span>,
    },
    {
      id: 'status',
      header: t('control.discrepancies.columns.status'),
      cell: (row) => <StatusBadge status={row.status} />,
    },
    {
      id: 'created',
      header: t('control.discrepancies.columns.created'),
      hideOnCard: true,
      cell: (row) => formatters.dateTime(row.createdAt),
    },
  ];
  const actions = (row: Discrepancy): RowAction<Discrepancy>[] => [
    {
      id: 'view',
      label: t('control.discrepancies.view'),
      onSelect: () => setSelected(row),
    },
    {
      id: 'resolve',
      label: t('control.discrepancies.resolve'),
      hidden: !canResolve || row.status !== 'OPEN',
      onSelect: () => setResolving(row),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('control.discrepancies.title')}
        description={t('control.discrepancies.description')}
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('control.discrepancies.columns.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={DISCREPANCY_STATUSES.map((value) => ({
            value,
            label: t(`control.discrepancies.status.${value}`),
          }))}
        />
        <FilterSelect
          label={t('control.discrepancies.columns.type')}
          value={type ?? ''}
          onChange={(value) => state.setFilter('type', value)}
          options={DISCREPANCY_TYPES.map((value) => ({
            value,
            label: t(`control.discrepancies.type.${value}`),
          }))}
        />
        {warehouses.items.length > 0 ? (
          <FilterSelect
            label={t('control.discrepancies.columns.warehouse')}
            value={warehouseId ?? ''}
            onChange={(value) => state.setFilter('warehouseId', value)}
            options={warehouses.items.map((warehouse) => ({
              value: warehouse.id,
              label: warehouse.name,
            }))}
          />
        ) : null}
        {canBrowseProducts ? (
          <div className="min-w-64 flex-1">
            <ProductPicker
              label={t('control.discrepancies.columns.product')}
              value={
                productId && product.data
                  ? { id: product.data.id, sku: product.data.sku, name: product.data.name }
                  : null
              }
              onChange={(picked) => state.setFilter('productId', picked?.id ?? '')}
            />
          </div>
        ) : null}
        <Field label={t('control.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={createdFrom ?? ''}
              onChange={(event) => state.setFilter('createdFrom', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('control.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={createdTo ?? ''}
              onChange={(event) => state.setFilter('createdTo', event.target.value)}
            />
          )}
        </Field>
      </ListToolbar>
      <DataTable
        caption={t('control.discrepancies.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getRowLabel={(row) => row.product?.name ?? t(`control.discrepancies.type.${row.type}`)}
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
                ? t('control.discrepancies.emptyFiltered')
                : t('control.discrepancies.empty')
            }
          />
        }
      />
      {selected && !resolving ? (
        <DetailDrawer
          discrepancy={rows.find((row) => row.id === selected.id) ?? selected}
          onClose={() => setSelected(null)}
          onResolve={() => setResolving(selected)}
        />
      ) : null}
      {resolving ? (
        <ResolveDiscrepancyDialog
          key={resolving.id}
          discrepancy={resolving}
          onClose={() => {
            setResolving(null);
            setSelected(null);
          }}
        />
      ) : null}
    </>
  );
}
