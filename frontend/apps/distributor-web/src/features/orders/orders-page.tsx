import {
  useListOrdersInfinite,
  type ListOrdersParams,
  type OrderSummary,
} from '@distributor/api-client';
import {
  Button,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  FormDialog,
  Input,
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
import { Bookmark, ClipboardCheck, Plus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Can } from '../../auth/permissions';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ExportButton } from '../exports/export-button';
import { useRouteLookup } from '../master/lookups';
import { HoldReasonBadges } from './hold-reasons';
import { OrderStatusBadge } from './order-status-badge';
import { HOLD_REASONS, ORDER_STATUSES } from './order-types';
import { canonicalSearch, useSavedViews } from './saved-views';

const ALL = 'ALL';

function SaveViewDialog({
  open,
  onOpenChange,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (name: string) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | undefined>();
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setName('');
          setError(undefined);
        }
        onOpenChange(next);
      }}
      title={t('orders.views.saveTitle')}
      description={t('orders.views.saveBody')}
      formId={formId}
      submitLabel={t('orders.views.save')}
    >
      <form
        id={formId}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim() === '') {
            setError(t('validation.required'));
            return;
          }
          onSave(name.trim());
          setName('');
          setError(undefined);
          onOpenChange(false);
        }}
      >
        <Field label={t('orders.views.name')} error={error}>
          {(control) => (
            <Input
              {...control}
              maxLength={40}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          )}
        </Field>
      </form>
    </FormDialog>
  );
}

/** FE-3.01: orders with a tab per status, filters in the URL and views saved on this device. */
export function OrdersPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const me = useMe();
  const routes = useRouteLookup();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'source', 'createdById', 'holdReason', 'routeId'],
  });
  const saved = useSavedViews(me.data?.id);
  const [saving, setSaving] = useState(false);

  const status = ORDER_STATUSES.find((value) => value === state.filters.status);
  const holdReason = HOLD_REASONS.find((value) => value === state.filters.holdReason);
  const source =
    state.filters.source === 'STAFF' || state.filters.source === 'PORTAL'
      ? state.filters.source
      : undefined;
  const queryParams: ListOrdersParams = {
    limit: 25,
    sort: '-createdAt',
    ...(state.q ? { q: state.q } : {}),
    ...(status ? { status } : {}),
    ...(holdReason ? { holdReason } : {}),
    ...(source ? { source } : {}),
    ...(state.filters.createdById === 'me' ? { createdById: 'me' } : {}),
    ...(state.filters.routeId ? { routeId: state.filters.routeId } : {}),
  };
  const query = useListOrdersInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);
  const current = canonicalSearch(params);

  const columns: DataTableColumn<OrderSummary>[] = [
    {
      id: 'orderNo',
      header: t('orders.columns.orderNo'),
      primary: true,
      cell: (order) => (
        <Link
          to={`/orders/${order.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          <span dir="ltr">{order.orderNo ?? t('orders.draftNo')}</span>
        </Link>
      ),
    },
    { id: 'retailer', header: t('orders.columns.retailer'), cell: (order) => order.retailer.name },
    {
      id: 'status',
      header: t('master.status'),
      cell: (order) => (
        <div className="grid gap-1">
          <OrderStatusBadge status={order.status} />
          <HoldReasonBadges reasons={order.holdReasons.map((reason) => reason.reason)} />
        </div>
      ),
    },
    {
      id: 'total',
      header: t('orders.columns.total'),
      cell: (order) => (
        <span dir="ltr">{formatters.money(order.total.amountMinor, order.total.currency)}</span>
      ),
    },
    {
      id: 'source',
      header: t('orders.columns.source'),
      hideOnCard: true,
      cell: (order) => t(`orders.source.${order.source}`),
    },
    {
      id: 'created',
      header: t('orders.columns.created'),
      cell: (order) => formatters.dateTime(order.createdAt),
    },
  ];
  const actions = (): RowAction<OrderSummary>[] => [
    {
      id: 'open',
      label: t('orders.open'),
      onSelect: (order) => void navigate(`/orders/${order.id}`),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('orders.title')}
        description={t('orders.description')}
        actions={
          <>
            <ExportButton type="orders" />
            <Can permission="orders.approve">
              <Button asChild variant="outline">
                <Link to="/orders/review">
                  <ClipboardCheck aria-hidden="true" />
                  {t('orders.reviewLink')}
                </Link>
              </Button>
            </Can>
            <Can permission="orders.create">
              <Button asChild>
                <Link to="/orders/new">
                  <Plus aria-hidden="true" />
                  {t('orders.new')}
                </Link>
              </Button>
            </Can>
          </>
        }
      />
      <div className="mb-4 overflow-x-auto" data-testid="status-tabs">
        <Tabs
          value={status ?? ALL}
          onValueChange={(value) => state.setFilter('status', value === ALL ? '' : value)}
        >
          <TabsList className="w-max min-w-full" aria-label={t('orders.tabsLabel')}>
            <TabsTrigger value={ALL} panel={false}>
              {t('orders.tabAll')}
            </TabsTrigger>
            {ORDER_STATUSES.map((value) => (
              <TabsTrigger key={value} value={value} panel={false}>
                {t(`orders.status.${value}`)}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>

      <section
        aria-label={t('orders.views.title')}
        className="mb-4 flex flex-wrap items-center gap-2"
      >
        <span className="text-sm font-medium">{t('orders.views.title')}</span>
        {saved.views.length === 0 ? (
          <span className="text-sm text-muted-foreground">{t('orders.views.none')}</span>
        ) : null}
        {saved.views.map((view) => (
          <span key={view.id} className="inline-flex items-center rounded-md border">
            <Button
              variant={view.search === current ? 'secondary' : 'ghost'}
              size="sm"
              aria-pressed={view.search === current}
              onClick={() => setParams(new URLSearchParams(view.search), { replace: true })}
            >
              {view.name}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label={t('orders.views.delete', { name: view.name })}
              onClick={() => saved.remove(view.id)}
            >
              <X aria-hidden="true" />
            </Button>
          </span>
        ))}
        <Button
          variant="outline"
          size="sm"
          disabled={current === ''}
          onClick={() => setSaving(true)}
        >
          <Bookmark aria-hidden="true" />
          {t('orders.views.saveCurrent')}
        </Button>
      </section>
      <SaveViewDialog
        open={saving}
        onOpenChange={setSaving}
        onSave={(name) => saved.add(name, current)}
      />

      <ListToolbar
        searchLabel={t('orders.search')}
        q={state.q}
        onSearch={state.setSearch}
        hasFilters={state.hasFilters}
        onClear={state.clear}
      >
        <FilterSelect
          label={t('orders.filters.source')}
          value={state.filters.source ?? ''}
          onChange={(value) => state.setFilter('source', value)}
          options={(['STAFF', 'PORTAL'] as const).map((value) => ({
            value,
            label: t(`orders.source.${value}`),
          }))}
        />
        <FilterSelect
          label={t('orders.filters.createdBy')}
          value={state.filters.createdById ?? ''}
          onChange={(value) => state.setFilter('createdById', value)}
          options={[{ value: 'me', label: t('orders.filters.mine') }]}
        />
        <FilterSelect
          label={t('orders.filters.holdReason')}
          value={state.filters.holdReason ?? ''}
          onChange={(value) => state.setFilter('holdReason', value)}
          options={HOLD_REASONS.map((value) => ({
            value,
            label: t(`orders.hold.reasons.${value}`),
          }))}
        />
        {routes.items.length > 0 ? (
          <FilterSelect
            label={t('orders.filters.route')}
            value={state.filters.routeId ?? ''}
            onChange={(value) => state.setFilter('routeId', value)}
            options={routes.items.map((route) => ({ value: route.id, label: route.name }))}
          />
        ) : null}
      </ListToolbar>
      <DataTable
        caption={t('orders.title')}
        columns={columns}
        rows={rows}
        getRowId={(order) => order.id}
        getRowLabel={(order) => order.orderNo ?? t('orders.draftNo')}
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
            title={state.hasFilters ? t('orders.emptyFiltered') : t('orders.empty')}
            description={state.hasFilters ? undefined : t('orders.emptyBody')}
          />
        }
      />
    </>
  );
}
