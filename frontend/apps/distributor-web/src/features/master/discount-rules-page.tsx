import {
  getProduct,
  useArchiveDiscountRule,
  useListDiscountRulesInfinite,
  invalidateApiPath,
  type DiscountRule,
} from '@distributor/api-client';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  FilterSelect,
  ListToolbar,
  notifySuccess,
  useErrorMessage,
  useListState,
  type DataTableColumn,
  type RowAction,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { Plus, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ArchiveDialog } from './archive-dialog';
import { findOverlappingRules } from './discount-rule-overlap';
import { RULE_TYPES, useRuleValueText, useTenantToday } from './discount-rule-types';
import { useCategoryLookup, usePriceListLookup } from './lookups';
import { StatusBadge } from './status-badge';
import { useActiveRules } from './use-overlapping-rules';
import { tenantQueryKey } from '@distributor/api-client';

/** Product names for the rules on the page (the rule carries only the product id). */
const useProductNames = (ids: string[]) => {
  const results = useQueries({
    queries: ids.map((id) => ({
      queryKey: tenantQueryKey(['product-name', id]),
      queryFn: async () => (await getProduct(id)).data.name,
      staleTime: 5 * 60_000,
    })),
  });
  return new Map(ids.map((id, index) => [id, results[index]?.data]));
};

/** DW-MD-11: discount rules (schemes). */
export function DiscountRulesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const today = useTenantToday();
  const categories = useCategoryLookup();
  const priceLists = usePriceListLookup();
  const { allowed: canManage = false } = usePermission('pricing.manage');
  const [archiving, setArchiving] = useState<DiscountRule | null>(null);
  const archive = useArchiveDiscountRule();
  const state = useListState(useSearchParams(), {
    filters: ['type', 'priceListId', 'status'],
    defaultSort: '-validFrom',
  });

  const type = RULE_TYPES.find((value) => value === state.filters.type);
  const status = state.filters.status ?? '';
  const query = useListDiscountRulesInfinite(
    {
      limit: 50,
      ...(state.q ? { q: state.q } : {}),
      ...(state.sort ? { sort: state.sort } : {}),
      ...(type ? { type } : {}),
      ...(state.filters.priceListId ? { priceListId: state.filters.priceListId } : {}),
      ...(status ? { status } : {}),
      ...(status.includes('ARCHIVED') ? { includeArchived: true } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);
  const productNames = useProductNames([
    ...new Set(rows.flatMap((r) => (r.productId ? [r.productId] : []))),
  ]);

  const valueText = useRuleValueText();
  const active = useActiveRules();
  /** Other active rules competing with this one (an active rule only; hidden while loading). */
  const overlapsOf = (rule: DiscountRule): DiscountRule[] =>
    rule.status === 'ACTIVE' && !active.isLoading
      ? findOverlappingRules(rule, active.rules, rule.id)
      : [];

  const columns: DataTableColumn<DiscountRule>[] = [
    {
      id: 'name',
      header: t('discountRules.name'),
      primary: true,
      sortField: 'name',
      cell: (r) => (
        <Link
          to={`/master/discount-rules/${r.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {r.name}
        </Link>
      ),
    },
    {
      id: 'type',
      header: t('discountRules.type'),
      cell: (r) => t(`discountRules.types.${r.type}`),
    },
    { id: 'value', header: t('discountRules.value'), cell: valueText },
    {
      id: 'target',
      header: t('discountRules.target'),
      cell: (r) =>
        r.productId
          ? (productNames.get(r.productId) ?? t('common.loading'))
          : r.categoryId
            ? `${t('discountRules.categoryPrefix')} ${categories.byId.get(r.categoryId)?.name ?? '—'}`
            : '—',
    },
    {
      id: 'scope',
      header: t('discountRules.scope'),
      cell: (r) =>
        r.priceListId
          ? (priceLists.byId.get(r.priceListId)?.name ?? '—')
          : t('discountRules.allRetailers'),
    },
    {
      id: 'validity',
      header: t('discountRules.validity'),
      cell: (r) => {
        const expired = r.validTo !== null && r.validTo !== undefined && r.validTo < today;
        const scheduled = r.validFrom > today;
        const overlaps = overlapsOf(r);
        return (
          <span className="flex flex-wrap items-center gap-1">
            <span>
              {formatters.date(r.validFrom)} –{' '}
              {r.validTo ? formatters.date(r.validTo) : t('discountRules.openEnded')}
            </span>
            {expired ? <Badge variant="secondary">{t('discountRules.expired')}</Badge> : null}
            {scheduled ? <Badge variant="outline">{t('discountRules.scheduled')}</Badge> : null}
            {overlaps.length > 0 ? (
              <Badge
                variant="warning"
                title={t('discountRules.overlap.badgeTitle', {
                  names: overlaps.map((o) => o.name).join(', '),
                })}
              >
                <TriangleAlert aria-hidden="true" />
                {t('discountRules.overlap.badge')}
              </Badge>
            ) : null}
          </span>
        );
      },
    },
    {
      id: 'priority',
      header: t('discountRules.priority'),
      sortField: 'priority',
      cell: (r) => r.priority ?? 0,
    },
    { id: 'status', header: t('master.status'), cell: (r) => <StatusBadge status={r.status} /> },
  ];
  const actions = (row: DiscountRule): RowAction<DiscountRule>[] => [
    {
      id: 'open',
      label: canManage ? t('common.edit') : t('common.view'),
      onSelect: (r) => void navigate(`/master/discount-rules/${r.id}`),
    },
    {
      id: 'archive',
      label: t('discountRules.deactivate'),
      destructive: true,
      hidden: !canManage || row.status === 'ARCHIVED',
      onSelect: setArchiving,
    },
  ];

  return (
    <>
      <PageHeader
        title={t('discountRules.title')}
        description={t('discountRules.description')}
        actions={
          <Can permission="pricing.manage">
            <Button asChild>
              <Link to="/master/discount-rules/new">
                <Plus aria-hidden="true" />
                {t('discountRules.new')}
              </Link>
            </Button>
          </Can>
        }
      />
      <ListToolbar
        searchLabel={t('discountRules.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('discountRules.type')}
          value={state.filters.type ?? ''}
          onChange={(value) => state.setFilter('type', value)}
          options={RULE_TYPES.map((value) => ({ value, label: t(`discountRules.types.${value}`) }))}
        />
        <FilterSelect
          label={t('discountRules.scope')}
          value={state.filters.priceListId ?? ''}
          onChange={(value) => state.setFilter('priceListId', value)}
          options={priceLists.items.map((p) => ({ value: p.id, label: p.name }))}
        />
        <FilterSelect
          label={t('master.status')}
          value={status}
          onChange={(value) => state.setFilter('status', value)}
          options={(['ACTIVE', 'INACTIVE', 'ARCHIVED'] as const).map((value) => ({
            value,
            label: t(`status.${value}`),
          }))}
        />
      </ListToolbar>
      <DataTable
        caption={t('discountRules.title')}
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
          <EmptyState
            title={state.hasFilters ? t('discountRules.emptyFiltered') : t('discountRules.empty')}
            description={state.hasFilters ? undefined : t('discountRules.emptyBody')}
          />
        }
      />
      <ArchiveDialog
        open={archiving !== null}
        onOpenChange={(open) => {
          if (!open) setArchiving(null);
        }}
        title={t('discountRules.deactivateTitle', { name: archiving?.name ?? '' })}
        description={t('discountRules.deactivateBody')}
        confirmLabel={t('discountRules.deactivate')}
        run={() => archive.mutateAsync({ id: archiving?.id ?? '' })}
        onDone={() => {
          notifySuccess(t('discountRules.deactivated'));
          void invalidateApiPath(queryClient, '/api/v1/discount-rules');
        }}
      />
    </>
  );
}
