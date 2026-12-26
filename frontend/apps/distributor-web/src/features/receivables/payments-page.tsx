import {
  useListPaymentsInfinite,
  type ListPaymentsParams,
  type Payment,
} from '@distributor/api-client';
import {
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
import { useUserNames } from '../stock/use-user-names';
import { PaymentDecisionDialog, type PaymentDecision } from './payment-decision-dialogs';
import { PaymentStatusBadge } from './payment-status-badge';
import { PAYMENT_METHODS, PAYMENT_SOURCES, PAYMENT_STATUSES } from './payment-types';
import { RecordPaymentDialog } from './record-payment-dialog';
import { RetailerName } from './retailer-select';

const oneOf = <T extends string>(values: readonly T[], value: string | undefined): T | undefined =>
  values.find((entry) => entry === value);

/** The field collections waiting for someone other than the collector to confirm them. */
function PendingCollections({
  onDecide,
}: {
  onDecide: (payment: Payment, d: PaymentDecision) => void;
}) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const names = useUserNames();
  const query = useListPaymentsInfinite(
    { status: 'PENDING_VERIFICATION', source: 'FIELD', limit: 50 },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);
  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>{t('payments.pending.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {query.isPending ? <PageSkeleton rows={2} /> : null}
        {query.isError ? (
          <ErrorState
            message={describe(query.error)}
            requestId={query.error.requestId}
            onRetry={() => void query.refetch()}
          />
        ) : null}
        {query.isSuccess && rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('payments.pending.empty')}</p>
        ) : null}
        {rows.length > 0 ? (
          <ul className="grid gap-3" aria-label={t('payments.pending.title')}>
            {rows.map((payment) => (
              <li
                key={payment.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
              >
                <div className="grid gap-0.5 text-sm">
                  <span className="font-medium">
                    <RetailerName retailerId={payment.retailerId} />
                  </span>
                  <span dir="ltr">
                    {payment.paymentNo} ·{' '}
                    {formatters.money(payment.amount.amountMinor, payment.amount.currency)} ·{' '}
                    {t(`payments.method.${payment.method}`)}
                  </span>
                  <span className="text-muted-foreground">
                    {t('payments.pending.collectedBy', {
                      name: payment.collectedBy
                        ? (names.get(payment.collectedBy) ?? t('stock.someoneElse'))
                        : '—',
                    })}
                    {payment.collectedAt ? ` · ${formatters.dateTime(payment.collectedAt)}` : ''}
                  </span>
                </div>
                <Can permission="payments.verify">
                  <div className="flex gap-2">
                    <Button
                      aria-label={t('payments.actions.verifyFor', { no: payment.paymentNo })}
                      onClick={() => onDecide(payment, 'verify')}
                    >
                      {t('payments.actions.verify')}
                    </Button>
                    <Button
                      variant="outline"
                      aria-label={t('payments.actions.rejectFor', { no: payment.paymentNo })}
                      onClick={() => onDecide(payment, 'reject')}
                    >
                      {t('payments.actions.reject')}
                    </Button>
                  </div>
                </Can>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** FE-7.01: payments (record one, verify or reject field collections) with filters in the URL. */
export function PaymentsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const names = useUserNames();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], {
    filters: ['status', 'method', 'source', 'retailerId'],
  });
  const { allowed: canVerify = false } = usePermission('payments.verify');
  const [recording, setRecording] = useState(false);
  const [deciding, setDeciding] = useState<{ payment: Payment; decision: PaymentDecision } | null>(
    null,
  );

  const status = oneOf(PAYMENT_STATUSES, state.filters.status);
  const method = oneOf(PAYMENT_METHODS, state.filters.method);
  const source = oneOf(PAYMENT_SOURCES, state.filters.source);
  const queryParams: ListPaymentsParams = {
    limit: 25,
    ...(status ? { status } : {}),
    ...(method ? { method } : {}),
    ...(source ? { source } : {}),
    ...(state.filters.retailerId ? { retailerId: state.filters.retailerId } : {}),
  };
  const query = useListPaymentsInfinite(queryParams, { query: pageOptions });
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<Payment>[] = [
    {
      id: 'paymentNo',
      header: t('payments.columns.paymentNo'),
      primary: true,
      cell: (payment) => (
        <span dir="ltr" className="font-medium">
          {payment.paymentNo}
        </span>
      ),
    },
    {
      id: 'retailer',
      header: t('payments.columns.retailer'),
      cell: (payment) => <RetailerName retailerId={payment.retailerId} />,
    },
    {
      id: 'amount',
      header: t('payments.columns.amount'),
      cell: (payment) => (
        <span dir="ltr" className="font-medium">
          {formatters.money(payment.amount.amountMinor, payment.amount.currency)}
        </span>
      ),
    },
    {
      id: 'method',
      header: t('payments.columns.method'),
      hideOnCard: true,
      cell: (payment) => t(`payments.method.${payment.method}`),
    },
    {
      id: 'source',
      header: t('payments.columns.source'),
      hideOnCard: true,
      cell: (payment) => t(`payments.source.${payment.source}`),
    },
    {
      id: 'status',
      header: t('payments.columns.status'),
      cell: (payment) => <PaymentStatusBadge status={payment.status} />,
    },
    {
      id: 'paidOn',
      header: t('payments.columns.paidOn'),
      cell: (payment) => formatters.date(payment.paidOn),
    },
    {
      id: 'reference',
      header: t('payments.columns.reference'),
      hideOnCard: true,
      cell: (payment) => (payment.reference ? <span dir="ltr">{payment.reference}</span> : '—'),
    },
    {
      id: 'collectedBy',
      header: t('payments.columns.collectedBy'),
      hideOnCard: true,
      cell: (payment) =>
        payment.collectedBy ? (names.get(payment.collectedBy) ?? t('stock.someoneElse')) : '—',
    },
  ];
  const actions = (payment: Payment): RowAction<Payment>[] => [
    {
      id: 'verify',
      label: t('payments.actions.verify'),
      hidden: !canVerify || payment.status !== 'PENDING_VERIFICATION',
      onSelect: () => setDeciding({ payment, decision: 'verify' }),
    },
    {
      id: 'reject',
      label: t('payments.actions.reject'),
      destructive: true,
      hidden: !canVerify || payment.status !== 'PENDING_VERIFICATION',
      onSelect: () => setDeciding({ payment, decision: 'reject' }),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('payments.title')}
        description={t('payments.description')}
        actions={
          <Can permission="payments.record">
            <Button onClick={() => setRecording(true)}>
              <Plus aria-hidden="true" />
              {t('payments.record.open')}
            </Button>
          </Can>
        }
      />
      <Can permission="payments.verify">
        <PendingCollections onDecide={(payment, decision) => setDeciding({ payment, decision })} />
      </Can>
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('payments.filters.status')}
          value={status ?? ''}
          onChange={(value) => state.setFilter('status', value)}
          options={PAYMENT_STATUSES.map((value) => ({
            value,
            label: t(`payments.status.${value}`),
          }))}
        />
        <FilterSelect
          label={t('payments.filters.method')}
          value={method ?? ''}
          onChange={(value) => state.setFilter('method', value)}
          options={PAYMENT_METHODS.map((value) => ({
            value,
            label: t(`payments.method.${value}`),
          }))}
        />
        <FilterSelect
          label={t('payments.filters.source')}
          value={source ?? ''}
          onChange={(value) => state.setFilter('source', value)}
          options={PAYMENT_SOURCES.map((value) => ({
            value,
            label: t(`payments.source.${value}`),
          }))}
        />
        <RetailerFilter
          value={state.filters.retailerId ?? ''}
          onChange={(value) => state.setFilter('retailerId', value)}
        />
      </ListToolbar>
      <DataTable
        caption={t('payments.title')}
        columns={columns}
        rows={rows}
        getRowId={(payment) => payment.id}
        getRowLabel={(payment) => payment.paymentNo}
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
            title={state.hasFilters ? t('payments.emptyFiltered') : t('payments.empty')}
            description={state.hasFilters ? undefined : t('payments.emptyBody')}
          />
        }
      />
      {recording ? <RecordPaymentDialog open onOpenChange={setRecording} /> : null}
      {deciding ? (
        <PaymentDecisionDialog
          key={`${deciding.payment.id}-${deciding.decision}`}
          payment={deciding.payment}
          decision={deciding.decision}
          onClose={() => setDeciding(null)}
        />
      ) : null}
    </>
  );
}
