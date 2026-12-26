import {
  useGetReceivableBalance,
  useListReceivableEntriesInfinite,
  type ReceivableBalance,
  type ReceivableEntry,
  type ReceivableEntryType,
} from '@distributor/api-client';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ErrorState,
  FilterSelect,
  ListToolbar,
  PageSkeleton,
  useErrorMessage,
  useListState,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ENTRY_TYPES } from './entry-types';

/** FE-3.05: the append-only ledger of one retailer (read only), in the order the API returns it. */
export function RetailerLedgerPage() {
  const { retailerId = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const state = useListState(useSearchParams(), { filters: ['type'] });
  const type = ENTRY_TYPES.find((value) => value === state.filters.type);
  const balance = useGetReceivableBalance<ReceivableBalance>(retailerId, {
    query: { select: (response) => response.data },
  });
  const entries = useListReceivableEntriesInfinite(
    { retailerId, limit: 50, ...(type ? { type } : {}) },
    { query: pageOptions },
  );
  const rows = flattenPages(entries.data);
  const money = (value: { amountMinor: number; currency: string }) =>
    formatters.money(value.amountMinor, value.currency);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/receivables/balances">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('receivables.back')}
      </Link>
    </Button>
  );
  if (balance.isPending) return <PageSkeleton />;
  if (balance.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(balance.error)}
          requestId={balance.error.requestId}
          onRetry={balance.error.status === 404 ? undefined : () => void balance.refetch()}
        />
      </div>
    );
  }
  const data = balance.data;

  const columns: DataTableColumn<ReceivableEntry>[] = [
    {
      id: 'posted',
      header: t('receivables.ledger.posted'),
      cell: (entry) => formatters.dateTime(entry.postedAt),
    },
    {
      id: 'type',
      header: t('receivables.ledger.type'),
      primary: true,
      cell: (entry) => (
        <Badge
          variant={
            entry.type === 'PAYMENT' || entry.type === 'CREDIT_NOTE' ? 'success' : 'secondary'
          }
        >
          {t(`receivables.entryType.${entry.type}`)}
        </Badge>
      ),
    },
    {
      id: 'document',
      header: t('receivables.ledger.document'),
      cell: (entry) =>
        entry.refType === 'ORDER' && entry.refId ? (
          <Link
            to={`/orders/${entry.refId}`}
            className="text-primary underline-offset-4 hover:underline"
          >
            <span dir="ltr">{entry.documentNo ?? t('receivables.ledger.order')}</span>
          </Link>
        ) : (
          <span dir="ltr">{entry.documentNo ?? '—'}</span>
        ),
    },
    {
      id: 'amount',
      header: t('receivables.ledger.amount'),
      cell: (entry) => (
        <span dir="ltr" className="font-medium">
          {money(entry.amount)}
        </span>
      ),
    },
    {
      id: 'effective',
      header: t('receivables.ledger.effective'),
      hideOnCard: true,
      cell: (entry) => formatters.date(entry.effectiveDate),
    },
    {
      id: 'by',
      header: t('receivables.ledger.by'),
      hideOnCard: true,
      cell: (entry) =>
        entry.actorType === 'SYSTEM' ? t('receivables.ledger.system') : (entry.actorLabel ?? '—'),
    },
    {
      id: 'reason',
      header: t('receivables.ledger.reason'),
      hideOnCard: true,
      cell: (entry) => entry.reason ?? '—',
    },
  ];
  const figures = [
    ['balance', money(data.balance)],
    ['openOrders', money(data.openOrdersValue)],
    ['creditLimit', data.creditLimit ? money(data.creditLimit) : t('receivables.noLimit')],
    ['availableCredit', data.availableCredit ? money(data.availableCredit) : '—'],
    [
      'lastPayment',
      data.lastPaymentAt ? formatters.date(data.lastPaymentAt) : t('receivables.never'),
    ],
  ] as const;

  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={data.retailerName}
        description={<span dir="ltr">{data.retailerCode}</span>}
        actions={
          <Button asChild variant="outline">
            <Link to={`/receivables/${retailerId}/statement`}>
              {t('receivables.statement.open')}
            </Link>
          </Button>
        }
      />
      <Card>
        <CardHeader>
          <CardTitle>{t('receivables.ledger.summary')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {figures.map(([name, value]) => (
              <div key={name} className="grid gap-0.5">
                <dt className="text-sm text-muted-foreground">{t(`receivables.${name}`)}</dt>
                <dd className="text-lg font-semibold" dir="ltr">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
      <section aria-labelledby="ledger-heading" className="grid gap-3">
        <h2 id="ledger-heading" className="text-lg font-semibold">
          {t('receivables.ledger.title')}
        </h2>
        <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
          <FilterSelect
            label={t('receivables.ledger.type')}
            value={state.filters.type ?? ''}
            onChange={(value) => state.setFilter('type', value)}
            options={ENTRY_TYPES.map((value: ReceivableEntryType) => ({
              value,
              label: t(`receivables.entryType.${value}`),
            }))}
          />
        </ListToolbar>
        <DataTable
          caption={t('receivables.ledger.title')}
          columns={columns}
          rows={rows}
          getRowId={(entry) => entry.id}
          getRowLabel={(entry) => entry.documentNo ?? t(`receivables.entryType.${entry.type}`)}
          isLoading={entries.isPending}
          error={
            entries.isError
              ? { message: describe(entries.error), requestId: entries.error.requestId }
              : undefined
          }
          onRetry={() => void entries.refetch()}
          hasNextPage={entries.hasNextPage}
          isFetchingNextPage={entries.isFetchingNextPage}
          onLoadMore={() => void entries.fetchNextPage()}
          isRefreshing={entries.isFetching && !entries.isFetchingNextPage && !entries.isPending}
          empty={
            <EmptyState
              title={
                state.hasFilters
                  ? t('receivables.ledger.emptyFiltered')
                  : t('receivables.ledger.empty')
              }
            />
          }
        />
      </section>
    </div>
  );
}
