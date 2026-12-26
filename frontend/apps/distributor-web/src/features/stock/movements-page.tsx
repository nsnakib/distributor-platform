import {
  useListStockMovementsInfinite,
  type StockMovement,
  type StockMovementType,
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
  useErrorMessage,
  useListState,
  type DataTableColumn,
} from '@distributor/ui';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useWarehouseLookup } from '../master/lookups';
import { ProductPicker } from '../master/product-picker';
import { MOVEMENT_TYPES } from './movement-types';
import { PersonName } from './people';
import { useUserNames } from './use-user-names';
import { dayBoundary } from './day-boundary';
import { BaseQuantity, DateTimeText, ProductLabel, QuantityBreakdown } from './product-info';
import { useProductInfo } from './use-product-info';

const TYPE_VARIANT: Record<StockMovementType, 'success' | 'destructive' | 'secondary' | 'default'> =
  {
    OPENING_BALANCE: 'default',
    RECEIPT: 'success',
    RESERVE: 'secondary',
    RELEASE: 'secondary',
    DISPATCH: 'destructive',
    DELIVERY_RETURN: 'success',
    CUSTOMER_RETURN: 'success',
    ADJUSTMENT_IN: 'success',
    ADJUSTMENT_OUT: 'destructive',
  };

/** DW-ST-02: the stock ledger, for all products or one product (FE-4.01). */
export function StockMovementsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const searchParams = useSearchParams();
  const state = useListState(searchParams, {
    filters: ['warehouseId', 'productId', 'type', 'refType', 'refId', 'createdFrom', 'createdTo'],
  });
  const warehouses = useWarehouseLookup();
  const names = useUserNames();
  const { warehouseId, productId, type, refType, refId, createdFrom, createdTo } = state.filters;
  const product = useProductInfo(productId === '' ? undefined : productId);

  const typeFilter = MOVEMENT_TYPES.find((value) => value === type);
  const from = createdFrom ? dayBoundary(createdFrom, false) : undefined;
  const to = createdTo ? dayBoundary(createdTo, true) : undefined;
  const query = useListStockMovementsInfinite(
    {
      limit: 50,
      ...(warehouseId ? { warehouseId } : {}),
      ...(productId ? { productId } : {}),
      ...(typeFilter ? { type: typeFilter } : {}),
      ...(refType ? { refType } : {}),
      ...(refId ? { refId } : {}),
      ...(from ? { createdFrom: from } : {}),
      ...(to ? { createdTo: to } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<StockMovement>[] = [
    {
      id: 'when',
      header: t('stock.movements.when'),
      primary: true,
      cell: (row) => <DateTimeText value={row.createdAt} />,
    },
    {
      id: 'type',
      header: t('stock.movements.type'),
      cell: (row) => (
        <Badge variant={TYPE_VARIANT[row.type]}>{t(`stock.movementTypes.${row.type}`)}</Badge>
      ),
    },
    {
      id: 'product',
      header: t('stock.movements.product'),
      cell: (row) => <ProductLabel productId={row.productId} />,
    },
    {
      id: 'warehouse',
      header: t('stock.movements.warehouse'),
      hideOnCard: true,
      cell: (row) => warehouses.byId.get(row.warehouseId)?.name ?? '—',
    },
    {
      id: 'onHand',
      header: t('stock.movements.onHandChange'),
      className: 'text-end',
      cell: (row) => (
        <div className="grid justify-items-end">
          <BaseQuantity value={row.onHandDelta} signed />
          <QuantityBreakdown productId={row.productId} quantityBase={row.onHandDelta} />
        </div>
      ),
    },
    {
      id: 'reserved',
      header: t('stock.movements.reservedChange'),
      className: 'text-end',
      cell: (row) => <BaseQuantity value={row.reservedDelta} signed />,
    },
    {
      id: 'reference',
      header: t('stock.movements.reference'),
      hideOnCard: true,
      cell: (row) =>
        row.refType ? (
          <span dir="ltr" className="text-sm">
            {row.refType}
            {row.refId ? ` ${row.refId.slice(0, 8)}` : ''}
          </span>
        ) : (
          '—'
        ),
    },
    {
      id: 'reason',
      header: t('stock.movements.reason'),
      hideOnCard: true,
      cell: (row) => row.reason ?? '—',
    },
    {
      id: 'actor',
      header: t('stock.movements.actor'),
      hideOnCard: true,
      cell: (row) => <PersonName userId={row.actor} names={names} />,
    },
  ];

  return (
    <>
      <div className="mb-2">
        <Button asChild variant="ghost" size="sm">
          <Link to="/stock">
            <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
            {t('stock.back')}
          </Link>
        </Button>
      </div>
      <PageHeader
        title={
          product.data
            ? t('stock.movements.titleFor', { name: product.data.name })
            : t('stock.movements.title')
        }
        description={t('stock.movements.description')}
      />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <div className="min-w-64 flex-1">
          <ProductPicker
            label={t('stock.movements.product')}
            value={
              productId && product.data
                ? { id: product.data.id, sku: product.data.sku, name: product.data.name }
                : null
            }
            onChange={(picked) => state.setFilter('productId', picked?.id ?? '')}
          />
        </div>
        <FilterSelect
          label={t('stock.movements.warehouse')}
          value={warehouseId ?? ''}
          onChange={(value) => state.setFilter('warehouseId', value)}
          options={warehouses.items.map((warehouse) => ({
            value: warehouse.id,
            label: warehouse.name,
          }))}
        />
        <FilterSelect
          label={t('stock.movements.type')}
          value={typeFilter ?? ''}
          onChange={(value) => state.setFilter('type', value)}
          options={MOVEMENT_TYPES.map((value) => ({
            value,
            label: t(`stock.movementTypes.${value}`),
          }))}
        />
        <Field label={t('stock.movements.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={createdFrom ?? ''}
              onChange={(event) => state.setFilter('createdFrom', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('stock.movements.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              value={createdTo ?? ''}
              onChange={(event) => state.setFilter('createdTo', event.target.value)}
            />
          )}
        </Field>
      </ListToolbar>
      {refType || refId ? (
        <p className="mb-4 text-sm text-muted-foreground">
          {t('stock.movements.referenceFilter', {
            reference: [refType, refId].filter(Boolean).join(' '),
          })}
        </p>
      ) : null}
      <DataTable
        caption={t('stock.movements.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => row.id}
        getRowLabel={(row) => t(`stock.movementTypes.${row.type}`)}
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
            title={
              state.hasFilters ? t('stock.movements.emptyFiltered') : t('stock.movements.empty')
            }
          />
        }
      />
    </>
  );
}
