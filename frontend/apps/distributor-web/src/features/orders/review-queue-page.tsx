import {
  ifMatch,
  invalidateApiPath,
  updateOrder,
  useGetOrder,
  useListOrdersInfinite,
  type Order,
  type OrderSummary,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  EmptyState,
  ErrorState,
  FilterSelect,
  ListToolbar,
  notifyError,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
  useListState,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { usePermissions } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { HoldReasonList } from './hold-reasons';
import { OrderActionDialog } from './order-action-dialog';
import { HOLD_REASONS, canPerform } from './order-types';
import { ShortagePanel } from './shortage-panel';
import {
  describeShorts,
  namedLinesOfOrder,
  reduceOrderLines,
  shortLinesOf,
  type ShortLine,
} from './stock-shortage';

/** Loads the lines of an order whose approval ran into missing stock and shows the shortage. */
function ShortageOfOrder({
  orderId,
  shorts,
  onRetry,
}: {
  orderId: string;
  shorts: ShortLine[];
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const queryClient = useQueryClient();
  const { permissions } = usePermissions();
  const order = useGetOrder<Order>(orderId, { query: { select: (response) => response.data } });
  const [reduced, setReduced] = useState(false);
  const [busy, setBusy] = useState(false);
  if (order.isPending) return <PageSkeleton rows={1} />;
  if (order.isError) {
    return (
      <ErrorState
        message={describe(order.error)}
        requestId={order.error.requestId}
        onRetry={() => void order.refetch()}
      />
    );
  }
  const data = order.data;
  const result = reduceOrderLines(data, shorts);
  const reduce = async () => {
    if (result.lines.length === 0 || !result.changed) {
      notifyError(t('orders.shortage.cannotReduce'));
      return;
    }
    setBusy(true);
    try {
      await updateOrder(data.id, { lines: result.lines }, { 'If-Match': ifMatch(data.version) });
      await invalidateApiPath(queryClient, '/api/v1/orders');
      setReduced(true);
      notifySuccess(t('orders.shortage.reducedDone'));
    } catch (error) {
      handleProblem(error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <ShortagePanel
      views={describeShorts(namedLinesOfOrder(data), shorts)}
      canReduce={canPerform('edit', data, permissions) && result.lines.length > 0}
      reduced={reduced}
      busy={busy}
      onReduce={() => void reduce()}
      onRetry={onRetry}
      retryLabel={t('orders.shortage.retryApprove')}
    />
  );
}

function ReviewCard({ order }: { order: OrderSummary }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { permissions } = usePermissions();
  const [dialog, setDialog] = useState<'approve' | 'reject' | null>(null);
  const [shorts, setShorts] = useState<ShortLine[] | null>(null);
  const canApprove = canPerform('approve', order, permissions);
  const canReject = canPerform('reject', order, permissions);
  const ref = {
    id: order.id,
    version: order.version,
    status: order.status,
    orderNo: order.orderNo,
  };
  const label = order.orderNo ?? t('orders.draftNo');
  return (
    <li className="grid gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link
            to={`/orders/${order.id}`}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            <span dir="ltr">{label}</span>
          </Link>
          <p className="text-sm">{order.retailer.name}</p>
          <p className="text-xs text-muted-foreground">
            {t(`orders.source.${order.source}`)} ·{' '}
            <time dateTime={order.submittedAt ?? order.createdAt}>
              {formatters.dateTime(order.submittedAt ?? order.createdAt)}
            </time>
          </p>
        </div>
        <p className="text-lg font-semibold" dir="ltr">
          {formatters.money(order.total.amountMinor, order.total.currency)}
        </p>
      </div>
      <HoldReasonList reasons={order.holdReasons} />
      {shorts ? (
        <ShortageOfOrder orderId={order.id} shorts={shorts} onRetry={() => setDialog('approve')} />
      ) : null}
      <div className="flex flex-wrap gap-2">
        {canApprove ? (
          <Button
            onClick={() => setDialog('approve')}
            aria-label={t('orders.review.approveOrder', { order: label })}
          >
            <Check aria-hidden="true" />
            {t('orders.actions.approve')}
          </Button>
        ) : null}
        {canReject ? (
          <Button
            variant="outline"
            onClick={() => setDialog('reject')}
            aria-label={t('orders.review.rejectOrder', { order: label })}
          >
            <X aria-hidden="true" />
            {t('orders.actions.reject')}
          </Button>
        ) : null}
        <Button asChild variant="ghost">
          <Link to={`/orders/${order.id}`}>{t('orders.open')}</Link>
        </Button>
      </div>
      {canApprove ? (
        <OrderActionDialog
          action="approve"
          order={ref}
          open={dialog === 'approve'}
          onOpenChange={(open) => setDialog(open ? 'approve' : null)}
          onDone={() => setShorts(null)}
          onFailed={(error) => {
            const found = shortLinesOf(error);
            if (found.length === 0) return false;
            setShorts(found);
            return true;
          }}
        />
      ) : null}
      {canReject ? (
        <OrderActionDialog
          action="reject"
          order={ref}
          open={dialog === 'reject'}
          onOpenChange={(open) => setDialog(open ? 'reject' : null)}
          onDone={() => setShorts(null)}
        />
      ) : null}
    </li>
  );
}

/** FE-3.04: orders waiting for approval, with why they are held and the numbers behind it. */
export function ReviewQueuePage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const state = useListState(useSearchParams(), { filters: ['holdReason'] });
  const holdReason = HOLD_REASONS.find((value) => value === state.filters.holdReason);
  const query = useListOrdersInfinite(
    { status: 'ON_HOLD', limit: 25, sort: '-createdAt', ...(holdReason ? { holdReason } : {}) },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  return (
    <>
      <PageHeader title={t('orders.review.title')} description={t('orders.review.description')} />
      <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
        <FilterSelect
          label={t('orders.filters.holdReason')}
          value={state.filters.holdReason ?? ''}
          onChange={(value) => state.setFilter('holdReason', value)}
          options={HOLD_REASONS.map((value) => ({
            value,
            label: t(`orders.hold.reasons.${value}`),
          }))}
        />
      </ListToolbar>
      {query.isPending ? <PageSkeleton /> : null}
      {query.isError ? (
        <ErrorState
          message={describe(query.error)}
          requestId={query.error.requestId}
          onRetry={() => void query.refetch()}
        />
      ) : null}
      {query.isSuccess && rows.length === 0 ? (
        <EmptyState
          title={state.hasFilters ? t('orders.review.emptyFiltered') : t('orders.review.empty')}
          description={state.hasFilters ? undefined : t('orders.review.emptyBody')}
        />
      ) : null}
      {rows.length > 0 ? (
        <ul className="grid gap-4" aria-label={t('orders.review.title')}>
          {rows.map((order) => (
            <ReviewCard key={order.id} order={order} />
          ))}
        </ul>
      ) : null}
      {query.hasNextPage ? (
        <div className="mt-4 flex justify-center">
          <Button
            variant="outline"
            loading={query.isFetchingNextPage}
            onClick={() => void query.fetchNextPage()}
          >
            {t('common.loadMore')}
          </Button>
        </div>
      ) : null}
      <Alert variant="info" className="mt-6">
        {t('orders.review.selfApprovalNote')}
      </Alert>
    </>
  );
}
