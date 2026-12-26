import { useListStockBalancesInfinite, type StockBalance } from '@distributor/api-client';
import {
  Badge,
  Button,
  CheckboxField,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { PackagePlus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ExportButton } from '../exports/export-button';
import { useCategoryLookup, useWarehouseLookup } from '../master/lookups';
import { ProductPicker } from '../master/product-picker';
import { BaseQuantity, QuantityBreakdown } from './product-info';
import { useProductInfo } from './use-product-info';

/** DW-ST-01: stock on hand, reserved and available per product and warehouse (FE-4.01). */
export function StockOverviewPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const state = useListState(useSearchParams(), {
    filters: ['warehouseId', 'categoryId', 'productId', 'lowStock'],
  });
  const warehouses = useWarehouseLookup();
  const categories = useCategoryLookup();
  const { allowed: canRequest = false } = usePermission('stock.adjust.request');
  const lowStock = state.filters.lowStock === 'true';
  const productId = state.filters.productId ?? '';
  const picked = useProductInfo(productId === '' ? undefined : productId);

  const query = useListStockBalancesInfinite(
    {
      limit: 25,
      ...(state.q ? { q: state.q } : {}),
      ...(state.filters.warehouseId ? { warehouseId: state.filters.warehouseId } : {}),
      ...(state.filters.categoryId ? { categoryId: state.filters.categoryId } : {}),
      ...(state.filters.productId ? { productId: state.filters.productId } : {}),
      ...(lowStock ? { lowStock: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<StockBalance>[] = [
    {
      id: 'sku',
      header: t('stock.overview.sku'),
      cell: (row) => <span dir="ltr">{row.sku}</span>,
    },
    {
      id: 'product',
      header: t('stock.overview.product'),
      primary: true,
      cell: (row) => <span className="font-medium">{row.productName}</span>,
    },
    {
      id: 'warehouse',
      header: t('stock.overview.warehouse'),
      cell: (row) => warehouses.byId.get(row.warehouseId)?.name ?? '—',
    },
    {
      id: 'onHand',
      header: t('stock.overview.onHand'),
      className: 'text-end',
      cell: (row) => (
        <div className="grid justify-items-end">
          <BaseQuantity value={row.onHandBase} />
          <QuantityBreakdown productId={row.productId} quantityBase={row.onHandBase} />
        </div>
      ),
    },
    {
      id: 'reserved',
      header: t('stock.overview.reserved'),
      className: 'text-end',
      cell: (row) => <BaseQuantity value={row.reservedBase} />,
    },
    {
      id: 'available',
      header: t('stock.overview.available'),
      className: 'text-end',
      cell: (row) => (
        <div className="grid justify-items-end gap-0.5">
          <BaseQuantity value={row.availableBase} />
          <QuantityBreakdown productId={row.productId} quantityBase={row.availableBase} />
          {row.availableBase <= 0 ? (
            <Badge variant="warning">{t('stock.overview.nothingAvailable')}</Badge>
          ) : null}
        </div>
      ),
    },
  ];

  const actions = (row: StockBalance): RowAction<StockBalance>[] => [
    {
      id: 'ledger',
      label: t('stock.overview.viewLedger'),
      onSelect: (balance) =>
        void navigate(
          `/stock/movements?productId=${balance.productId}&warehouseId=${balance.warehouseId}`,
        ),
    },
    {
      id: 'adjust',
      label: t('stock.overview.requestAdjustment'),
      hidden: !canRequest,
      onSelect: () =>
        void navigate(
          `/stock/adjustments?new=1&adjustProductId=${row.productId}&adjustWarehouseId=${row.warehouseId}`,
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('stock.overview.title')}
        description={t('stock.overview.description')}
        actions={
          <>
            <ExportButton type="stock-balances" />
            <Can permission="stock.receive">
              <Button asChild>
                <Link to="/stock/receipts/new">
                  <PackagePlus aria-hidden="true" />
                  {t('stock.receipt.title')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <ListToolbar
        searchLabel={t('stock.overview.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('stock.overview.warehouse')}
          value={state.filters.warehouseId ?? ''}
          onChange={(value) => state.setFilter('warehouseId', value)}
          options={warehouses.items
            .filter((warehouse) => warehouse.status === 'ACTIVE')
            .map((warehouse) => ({ value: warehouse.id, label: warehouse.name }))}
        />
        <FilterSelect
          label={t('stock.overview.category')}
          value={state.filters.categoryId ?? ''}
          onChange={(value) => state.setFilter('categoryId', value)}
          options={categories.items
            .filter((category) => category.status === 'ACTIVE')
            .map((category) => ({ value: category.id, label: category.name }))}
        />
        <div className="min-w-64">
          <ProductPicker
            label={t('stock.overview.product')}
            value={
              productId && picked.data
                ? { id: picked.data.id, sku: picked.data.sku, name: picked.data.name }
                : null
            }
            onChange={(product) => state.setFilter('productId', product?.id ?? '')}
          />
        </div>
        <CheckboxField
          label={t('stock.overview.lowStock')}
          hint={t('stock.overview.lowStockHint')}
          checked={lowStock}
          onCheckedChange={(checked) => state.setFilter('lowStock', checked ? 'true' : '')}
        />
      </ListToolbar>
      <DataTable
        caption={t('stock.overview.title')}
        columns={columns}
        rows={rows}
        getRowId={(row) => `${row.warehouseId}:${row.productId}`}
        getRowLabel={(row) => row.productName}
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
            title={state.hasFilters ? t('stock.overview.emptyFiltered') : t('stock.overview.empty')}
            description={state.hasFilters ? undefined : t('stock.overview.emptyBody')}
          />
        }
      />
    </>
  );
}
