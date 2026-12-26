import {
  ifMatch,
  invalidateApiPath,
  submitOrder,
  updateOrder,
  useGetOrder,
  type Order,
  type OrderWarning,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  notifyError,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Check, CalendarClock, PackageX, Pencil, Send, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { usePermissions } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useOnline } from '../../lib/use-online';
import { useWarehouseLookup } from '../master/lookups';
import { RecordReturnDialog } from '../returns/record-return-dialog';
import { canRecordReturn } from '../returns/return-logic';
import { useAttemptKey } from './attempt-key';
import { EditOrderDialog } from './edit-order-dialog';
import { HoldReasonList } from './hold-reasons';
import { OrderActionDialog } from './order-action-dialog';
import { OrderLinesTable } from './order-lines-table';
import { OrderStatusBadge } from './order-status-badge';
import { OrderTimeline } from './order-timeline';
import { OrderWarnings } from './order-warnings';
import { RescheduleDialog } from './reschedule-dialog';
import { canPerform, type OrderAction } from './order-types';
import { ShortagePanel } from './shortage-panel';
import {
  describeShorts,
  namedLinesOfOrder,
  reduceOrderLines,
  shortLinesOf,
  type ShortLine,
} from './stock-shortage';

interface Shortage {
  shorts: ShortLine[];
  during: 'submit' | 'approve';
  reduced: boolean;
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/** FE-3.01 and FE-3.03: one order with its lines, timeline, and the actions the API allows. */
export function OrderDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const handleProblem = useProblemHandler();
  const queryClient = useQueryClient();
  const online = useOnline();
  const location = useLocation();
  const navigate = useNavigate();
  const { permissions } = usePermissions();
  const warehouses = useWarehouseLookup();
  const attempt = useAttemptKey();
  const order = useGetOrder<Order>(id, { query: { select: (response) => response.data } });
  const [dialog, setDialog] = useState<
    'approve' | 'reject' | 'cancel' | 'edit' | 'record-return' | 'reschedule' | null
  >(null);
  const [busy, setBusy] = useState(false);
  const [shortage, setShortage] = useState<Shortage | null>(null);
  const [fresh, setFresh] = useState<OrderWarning[] | null>(null);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/orders">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('orders.back')}
      </Link>
    </Button>
  );
  if (order.isPending) return <PageSkeleton />;
  if (order.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(order.error)}
          requestId={order.error.requestId}
          onRetry={order.error.status === 404 ? undefined : () => void order.refetch()}
        />
      </div>
    );
  }

  const data = order.data;
  const allowed = (action: OrderAction) => canPerform(action, data, permissions);
  // Warnings of the response that created this order arrive with the navigation state.
  const stateWarnings = (location.state as { warnings?: OrderWarning[] } | null)?.warnings ?? [];
  const warnings = fresh ?? (data.warnings.length > 0 ? data.warnings : stateWarnings);
  const refresh = () => invalidateApiPath(queryClient, '/api/v1/orders');

  const runSubmit = async () => {
    setBusy(true);
    try {
      // One Idempotency-Key per attempt; reused while the outcome is uncertain, new after an answer.
      const response = await submitOrder(data.id, {
        'Idempotency-Key': attempt.get(),
        'If-Match': ifMatch(data.version),
      });
      attempt.settle();
      setShortage(null);
      setFresh(response.data.warnings);
      await refresh();
      notifySuccess(
        response.data.status === 'ON_HOLD'
          ? t('orders.actions.submitHeld')
          : t('orders.actions.submitDone'),
      );
    } catch (error) {
      attempt.settle(error);
      const shorts = shortLinesOf(error);
      if (shorts.length > 0) setShortage({ shorts, during: 'submit', reduced: false });
      else handleProblem(error);
    } finally {
      setBusy(false);
    }
  };

  const reduce = async () => {
    if (!shortage) return;
    const result = reduceOrderLines(data, shortage.shorts);
    if (result.lines.length === 0 || !result.changed) {
      notifyError(t('orders.shortage.cannotReduce'));
      return;
    }
    setBusy(true);
    try {
      await updateOrder(data.id, { lines: result.lines }, { 'If-Match': ifMatch(data.version) });
      await refresh();
      setShortage({ ...shortage, reduced: true });
      notifySuccess(t('orders.shortage.reducedDone'));
    } catch (error) {
      handleProblem(error);
    } finally {
      setBusy(false);
    }
  };

  const showShortage = (error: unknown): boolean => {
    const shorts = shortLinesOf(error);
    if (shorts.length === 0) return false;
    setShortage({ shorts, during: 'approve', reduced: false });
    return true;
  };

  const canReduce = allowed('edit');
  // Not in `allowedActions` (the contract lists no reschedule): the status and permission decide.
  const canReschedule = data.status === 'DELIVERY_FAILED' && permissions.has('orders.reschedule');
  const canRecord = canRecordReturn(data.status) && permissions.has('returns.request');
  const views = shortage ? describeShorts(namedLinesOfOrder(data), shortage.shorts) : [];
  const nothingLeft =
    shortage !== null && reduceOrderLines(data, shortage.shorts).lines.length === 0;
  const label = data.orderNo ?? t('orders.draftNo');
  const warehouse = warehouses.byId.get(data.warehouseId)?.name;
  const dialogOrder = {
    id: data.id,
    version: data.version,
    status: data.status,
    orderNo: data.orderNo,
  };

  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={label}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <OrderStatusBadge status={data.status} />
            <span>{data.retailer.name}</span>
          </span>
        }
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            {canRecord ? (
              <Button variant="outline" onClick={() => setDialog('record-return')}>
                <PackageX aria-hidden="true" />
                {t('returns.record.action')}
              </Button>
            ) : null}
            {canReschedule ? (
              <Button onClick={() => setDialog('reschedule')}>
                <CalendarClock aria-hidden="true" />
                {t('orders.reschedule.action')}
              </Button>
            ) : null}
            {allowed('edit') ? (
              <Button variant="outline" onClick={() => setDialog('edit')}>
                <Pencil aria-hidden="true" />
                {t('orders.actions.edit')}
              </Button>
            ) : null}
            {allowed('cancel') ? (
              <Button variant="outline" onClick={() => setDialog('cancel')}>
                {t('orders.actions.cancel')}
              </Button>
            ) : null}
            {allowed('reject') ? (
              <Button variant="outline" onClick={() => setDialog('reject')}>
                <X aria-hidden="true" />
                {t('orders.actions.reject')}
              </Button>
            ) : null}
            {allowed('approve') ? (
              <Button onClick={() => setDialog('approve')}>
                <Check aria-hidden="true" />
                {t('orders.actions.approve')}
              </Button>
            ) : null}
            {allowed('submit') ? (
              <Button loading={busy} disabled={!online} onClick={() => void runSubmit()}>
                <Send aria-hidden="true" />
                {t('orders.actions.submit')}
              </Button>
            ) : null}
          </div>
        }
      />

      {!online && allowed('submit') ? (
        <Alert variant="info">{t('orders.create.offlineSubmit')}</Alert>
      ) : null}
      {shortage ? (
        <ShortagePanel
          views={views}
          canReduce={canReduce && !nothingLeft}
          reduced={shortage.reduced}
          busy={busy}
          onReduce={() => void reduce()}
          onRetry={() => (shortage.during === 'submit' ? void runSubmit() : setDialog('approve'))}
          retryLabel={
            shortage.during === 'submit'
              ? t('orders.shortage.retrySubmit')
              : t('orders.shortage.retryApprove')
          }
        />
      ) : null}
      <OrderWarnings warnings={warnings} />
      {data.status === 'ON_HOLD' && data.holdReasons.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>{t('orders.hold.title')}</CardTitle>
          </CardHeader>
          <CardContent>
            <HoldReasonList reasons={data.holdReasons} />
          </CardContent>
        </Card>
      ) : null}
      {data.statusReason ? (
        <Alert
          variant="info"
          title={t(`orders.reasonTitle.${data.status}`, {
            defaultValue: t('orders.reasonTitle.default'),
          })}
        >
          {data.statusReason}
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.detail.facts')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Fact label={t('orders.columns.retailer')}>
              {permissions.has('retailers.read') ? (
                <Link
                  to={`/master/retailers/${data.retailer.id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {data.retailer.name}
                </Link>
              ) : (
                data.retailer.name
              )}{' '}
              <span dir="ltr" className="text-muted-foreground">
                {data.retailer.code}
              </span>
            </Fact>
            <Fact label={t('orders.columns.source')}>{t(`orders.source.${data.source}`)}</Fact>
            {warehouse ? <Fact label={t('orders.detail.warehouse')}>{warehouse}</Fact> : null}
            <Fact label={t('orders.columns.created')}>{formatters.dateTime(data.createdAt)}</Fact>
            {data.submittedAt ? (
              <Fact label={t('orders.detail.submittedAt')}>
                {formatters.dateTime(data.submittedAt)}
              </Fact>
            ) : null}
            {data.acceptedAt ? (
              <Fact label={t('orders.detail.acceptedAt')}>
                {formatters.dateTime(data.acceptedAt)}
              </Fact>
            ) : null}
            {data.requestedDeliveryDate ? (
              <Fact label={t('orders.create.requestedDate')}>
                {formatters.date(data.requestedDeliveryDate)}
              </Fact>
            ) : null}
            {data.note ? <Fact label={t('orders.create.note')}>{data.note}</Fact> : null}
          </dl>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.lines.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderLinesTable order={data} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.timeline.title')}</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderTimeline orderId={data.id} />
        </CardContent>
      </Card>

      {(['approve', 'reject', 'cancel'] as const).map((action) =>
        allowed(action) ? (
          <OrderActionDialog
            key={action}
            action={action}
            order={dialogOrder}
            open={dialog === action}
            onOpenChange={(open) => setDialog(open ? action : null)}
            onDone={(done) => {
              setShortage(null);
              setFresh(done.warnings);
            }}
            {...(action === 'approve' ? { onFailed: showShortage } : {})}
          />
        ) : null,
      )}
      {canRecord && dialog === 'record-return' ? (
        <RecordReturnDialog
          order={data}
          onClose={() => setDialog(null)}
          onCreated={(created) => {
            setDialog(null);
            void navigate(`/returns/${created.id}`);
          }}
        />
      ) : null}
      {canReschedule && dialog === 'reschedule' ? (
        <RescheduleDialog
          order={data}
          canSeeTrips={permissions.has('trips.read')}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {allowed('edit') && dialog === 'edit' ? (
        <EditOrderDialog
          order={data}
          open
          onOpenChange={(open) => setDialog(open ? 'edit' : null)}
          onSaved={() => setShortage(null)}
        />
      ) : null}
    </div>
  );
}
