import { useListProductsInfinite, type Product, type ProductStatus } from '@distributor/api-client';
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
import { useCategoryLookup } from './lookups';
import { StatusBadge } from './status-badge';

const STATUSES: ProductStatus[] = ['ACTIVE', 'INACTIVE', 'ARCHIVED'];

/** DW-MD-03: products with search, filters and sort in the URL. */
export function ProductsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const state = useListState(useSearchParams(), {
    filters: ['categoryId', 'status'],
    defaultSort: 'name',
  });
  const { allowed: canManage = false } = usePermission('catalogue.manage');
  const { allowed: canImport = false } = usePermission('imports.catalogue');
  const categories = useCategoryLookup();

  const status = state.filters.status ?? '';
  const query = useListProductsInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(state.filters.categoryId ? { categoryId: state.filters.categoryId } : {}),
      ...(status ? { status } : {}),
      // Archived rows are hidden unless asked for (API design 5.4).
      ...(status === 'ARCHIVED' ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Product>[] = [
    {
      id: 'sku',
      header: t('products.sku'),
      sortField: 'sku',
      cell: (p) => <span dir="ltr">{p.sku}</span>,
    },
    {
      id: 'name',
      header: t('products.name'),
      primary: true,
      sortField: 'name',
      cell: (p) => (
        <Link
          to={`/master/products/${p.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {p.name}
        </Link>
      ),
    },
    {
      id: 'category',
      header: t('products.category'),
      cell: (p) => categories.byId.get(p.categoryId)?.name ?? '—',
    },
    {
      id: 'barcode',
      header: t('products.barcode'),
      cell: (p) => <span dir="ltr">{p.barcode ?? '—'}</span>,
    },
    {
      id: 'baseUnit',
      header: t('products.baseUnit'),
      cell: (p) => <span dir="ltr">{p.baseUnit}</span>,
    },
    {
      id: 'taxCategory',
      header: t('products.taxCategory'),
      cell: (p) => <span dir="ltr">{p.taxCategory}</span>,
    },
    { id: 'status', header: t('master.status'), cell: (p) => <StatusBadge status={p.status} /> },
  ];
  const actions = (): RowAction<Product>[] => [
    {
      id: 'open',
      label: canManage ? t('common.edit') : t('common.view'),
      onSelect: (p) => void navigate(`/master/products/${p.id}`),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('products.title')}
        description={t('products.description')}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link to="/master/imports?upload=PRODUCTS">
                  <Upload aria-hidden="true" />
                  {t('products.import')}
                </Link>
              </Button>
            ) : null}
            <Can permission="catalogue.manage">
              <Button asChild>
                <Link to="/master/products/new">
                  <Plus aria-hidden="true" />
                  {t('products.new')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <ListToolbar
        searchLabel={t('products.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('products.category')}
          value={state.filters.categoryId ?? ''}
          onChange={(value) => state.setFilter('categoryId', value)}
          options={categories.items
            .filter((c) => c.status === 'ACTIVE')
            .map((c) => ({ value: c.id, label: c.name }))}
        />
        <FilterSelect
          label={t('master.status')}
          value={status}
          onChange={(value) => state.setFilter('status', value)}
          options={STATUSES.map((value) => ({ value, label: t(`status.${value}`) }))}
        />
      </ListToolbar>
      <DataTable
        caption={t('products.title')}
        columns={columns}
        rows={rows}
        getRowId={(p) => p.id}
        getRowLabel={(p) => p.name}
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
          state.hasFilters ? (
            <EmptyState title={t('products.emptyFiltered')} />
          ) : (
            <EmptyState
              title={t('products.empty')}
              description={t('products.emptyBody')}
              action={
                canImport ? (
                  <Button asChild>
                    <Link to="/master/imports?upload=PRODUCTS">{t('products.import')}</Link>
                  </Button>
                ) : undefined
              }
            />
          )
        }
      />
    </>
  );
}
