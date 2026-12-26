import {
  invalidateApiPath,
  useCancelDeliveryTrip,
  useDispatchDeliveryTrip,
  useGetDeliveryTrip,
  useMarkTripReturned,
  useReplaceTripOrders,
  type Trip,
  type TripDelivery,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  ErrorState,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ClipboardCheck,
  Gift,
  ListChecks,
  PackageCheck,
  Pencil,
  Phone,
  Truck,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { BaseQuantity, DateTimeText, QuantityBreakdown } from '../stock/product-info';
import { EditTripDialog } from './edit-trip-dialog';
import { unresolvedDeliveryIds } from './check-in-logic';
import { hasCode, orderIdsOf, tripOrderCode, type TripOrderCode } from './fulfilment-errors';
import { StopOutcome } from './stop-outcome';
import { addressLines, withoutOrders } from './trip-logic';
import { TripOrderProblem } from './trip-order-problem';
import { TripOrdersDialog } from './trip-orders-dialog';
import { TripStatusBadge } from './trip-status-badge';

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

function StopCard({
  delivery,
  showStatus,
  canReadOrders,
  showOutcome,
  highlighted,
}: {
  delivery: TripDelivery;
  showStatus: boolean;
  canReadOrders: boolean;
  showOutcome: boolean;
  highlighted: boolean;
}) {
  const { t } = useTranslation();
  const { retailer } = delivery;
  const address = addressLines(retailer);
  return (
    <li
      className={`grid gap-3 rounded-xl border p-4 ${highlighted ? 'border-destructive bg-destructive/5' : ''}`}
      data-unresolved={highlighted ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <span className="text-sm text-muted-foreground">
            {t('trips.stop', { n: delivery.stopSequence })}
          </span>
          <h3 className="text-lg font-semibold">{retailer.name}</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {showStatus ? (
            <Badge variant="outline">{t(`trips.deliveryStatus.${delivery.status}`)}</Badge>
          ) : null}
          {canReadOrders ? (
            <Link
              to={`/orders/${delivery.orderId}`}
              className="text-sm font-medium text-primary underline-offset-4 hover:underline"
            >
              <span dir="ltr">{delivery.orderNo}</span>
            </Link>
          ) : (
            <span dir="ltr" className="text-sm font-medium">
              {delivery.orderNo}
            </span>
          )}
        </div>
      </div>
      <div className="grid gap-1 text-sm">
        {address.length > 0 ? (
          <address className="not-italic">
            {address.map((line) => (
              <div key={line}>{line}</div>
            ))}
          </address>
        ) : (
          <span className="text-muted-foreground">{t('trips.noAddress')}</span>
        )}
        {retailer.phone ? (
          <a
            href={`tel:${retailer.phone}`}
            dir="ltr"
            className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
          >
            <Phone className="size-4" aria-hidden="true" />
            {retailer.phone}
          </a>
        ) : null}
      </div>
      <ul
        className="grid gap-2 border-t pt-3"
        aria-label={t('trips.linesOf', { name: retailer.name })}
      >
        {delivery.lines.map((line) => (
          <li key={line.orderLineId} className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{line.productName}</span>
              <span dir="ltr" className="text-sm text-muted-foreground">
                {line.sku}
              </span>
              {line.isFree ? (
                <Badge variant="outline">
                  <Gift aria-hidden="true" />
                  {t('picking.line.free')}
                </Badge>
              ) : null}
            </span>
            <span className="grid justify-items-end">
              <span>
                <BaseQuantity value={line.quantityBase} />{' '}
                <span className="text-sm text-muted-foreground">{line.baseUnit}</span>
              </span>
              <QuantityBreakdown productId={line.productId} quantityBase={line.quantityBase} />
            </span>
          </li>
        ))}
      </ul>
      {showOutcome ? <StopOutcome deliveryId={delivery.id} /> : null}
    </li>
  );
}

/** FE-5.03: one trip with its stops, and the actions of a PLANNED trip. */
export function TripDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const { allowed: canManage = false } = usePermission('trips.manage');
  const { allowed: canReadOrders = false } = usePermission('orders.read');
  const trip = useGetDeliveryTrip<Trip>(id, { query: { select: (response) => response.data } });
  const dispatch = useDispatchDeliveryTrip();
  const markReturned = useMarkTripReturned();
  const cancel = useCancelDeliveryTrip();
  const replace = useReplaceTripOrders();
  const dispatchKey = useFormIdempotencyKey();
  const returnedKey = useFormIdempotencyKey();
  const [dialog, setDialog] = useState<
    'edit' | 'orders' | 'dispatch' | 'cancel' | 'returned' | null
  >(null);
  const [unresolved, setUnresolved] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [orderProblem, setOrderProblem] = useState<{
    code: TripOrderCode;
    orderIds: string[];
  } | null>(null);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/trips">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('trips.back')}
      </Link>
    </Button>
  );
  if (trip.isPending) return <PageSkeleton />;
  if (trip.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(trip.error)}
          requestId={trip.error.requestId}
          onRetry={trip.error.status === 404 ? undefined : () => void trip.refetch()}
        />
      </div>
    );
  }

  const data = trip.data;
  const planned = data.status === 'PLANNED';
  const refresh = async () => {
    await invalidateApiPath(queryClient, '/api/v1/delivery-trips');
    await invalidateApiPath(queryClient, '/api/v1/orders');
  };
  const labels = new Map(data.deliveries.map((delivery) => [delivery.orderId, delivery.orderNo]));
  const orderIds = data.deliveries.map((delivery) => delivery.orderId);

  const fail = async (error: unknown) => {
    const code = tripOrderCode(error);
    if (code) {
      setOrderProblem({ code, orderIds: orderIdsOf(error) });
      setProblem(null);
    } else {
      setProblem(describe(error));
      setOrderProblem(null);
    }
    // A trip or order that changed under us: show the current state.
    if (code || hasCode(error, 'TRIP_INVALID_TRANSITION')) await refresh();
  };

  const runDispatch = async () => {
    setProblem(null);
    setOrderProblem(null);
    try {
      await dispatch.mutateAsync({
        id: data.id,
        headers: { 'Idempotency-Key': dispatchKey.keyFor('dispatch') },
      });
      dispatchKey.settle();
      setDialog(null);
      await refresh();
      notifySuccess(t('trips.dispatch.done'));
    } catch (error) {
      dispatchKey.settle(error);
      setDialog(null);
      await fail(error);
    }
  };

  const runMarkReturned = async () => {
    setProblem(null);
    setOrderProblem(null);
    setUnresolved([]);
    try {
      await markReturned.mutateAsync({
        id: data.id,
        headers: { 'Idempotency-Key': returnedKey.keyFor(data.id) },
      });
      returnedKey.settle();
      setDialog(null);
      await refresh();
      notifySuccess(t('trips.returned.done'));
    } catch (error) {
      returnedKey.settle(error);
      setDialog(null);
      setUnresolved(unresolvedDeliveryIds(error));
      setProblem(describe(error));
      if (hasCode(error, 'TRIP_INVALID_TRANSITION')) await refresh();
    }
  };

  const runCancel = async () => {
    setProblem(null);
    setOrderProblem(null);
    try {
      await cancel.mutateAsync({ id: data.id });
      setDialog(null);
      await refresh();
      notifySuccess(t('trips.cancel.done'));
    } catch (error) {
      setDialog(null);
      await fail(error);
    }
  };

  const removeOffending = async () => {
    if (!orderProblem) return;
    try {
      await replace.mutateAsync({
        id: data.id,
        data: { orderIds: withoutOrders(orderIds, orderProblem.orderIds) },
      });
      setOrderProblem(null);
      await refresh();
      notifySuccess(t('trips.orders.done'));
    } catch (error) {
      await fail(error);
    }
  };

  const remaining = orderProblem ? withoutOrders(orderIds, orderProblem.orderIds) : orderIds;
  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={<span dir="ltr">{data.tripNo}</span>}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <TripStatusBadge status={data.status} />
            <span>{data.routeName}</span>
            <span>{formatters.date(data.tripDate)}</span>
          </span>
        }
        actions={
          data.status === 'DISPATCHED' && canManage ? (
            <Button onClick={() => setDialog('returned')}>
              <PackageCheck aria-hidden="true" />
              {t('trips.returned.action')}
            </Button>
          ) : data.status === 'RETURNED' && canManage ? (
            <Button asChild size="lg">
              <Link to={`/delivery-trips/${data.id}/check-in`}>
                <ClipboardCheck aria-hidden="true" />
                {t('trips.checkIn.action')}
              </Link>
            </Button>
          ) : data.status === 'CLOSED' && canManage ? (
            <Button asChild variant="outline">
              <Link to={`/delivery-trips/${data.id}/check-in`}>
                <ClipboardCheck aria-hidden="true" />
                {t('trips.checkIn.viewResult')}
              </Link>
            </Button>
          ) : planned && canManage ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="outline" onClick={() => setDialog('edit')}>
                <Pencil aria-hidden="true" />
                {t('trips.edit.action')}
              </Button>
              <Button variant="outline" onClick={() => setDialog('orders')}>
                <ListChecks aria-hidden="true" />
                {t('trips.orders.action')}
              </Button>
              <Button variant="outline" onClick={() => setDialog('cancel')}>
                {t('trips.cancel.action')}
              </Button>
              <Button onClick={() => setDialog('dispatch')}>
                <Truck aria-hidden="true" />
                {t('trips.dispatch.action')}
              </Button>
            </div>
          ) : null
        }
      />

      {data.status === 'CANCELLED' ? (
        <Alert variant="info">{t('trips.cancelledHint')}</Alert>
      ) : null}
      {data.status === 'RETURNED' && canManage ? (
        <Alert variant="info" title={t('trips.checkIn.waitingTitle')}>
          {t('trips.checkIn.waitingBody')}
        </Alert>
      ) : null}
      {problem ? (
        <Alert variant="destructive">
          <p>{problem}</p>
          {unresolved.length > 0 ? (
            <ul className="mt-1 list-disc ps-4" aria-label={t('trips.returned.pendingStops')}>
              {unresolved.map((deliveryId) => {
                const stop = data.deliveries.find((candidate) => candidate.id === deliveryId);
                return (
                  <li key={deliveryId}>
                    {stop
                      ? `${t('trips.stop', { n: stop.stopSequence })} · ${stop.retailer.name} · ${stop.orderNo}`
                      : deliveryId.slice(0, 8)}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </Alert>
      ) : null}
      {orderProblem ? (
        <TripOrderProblem
          code={orderProblem.code}
          orderIds={orderProblem.orderIds}
          labels={labels}
          busy={replace.isPending}
          onRemove={() => void removeOffending()}
          removeDisabledReason={
            remaining.length === 0 ? t('trips.problem.wouldBeEmpty') : undefined
          }
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('trips.facts')}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Fact label={t('trips.fields.driver')}>{data.driverName}</Fact>
            <Fact label={t('trips.fields.date')}>{formatters.date(data.tripDate)}</Fact>
            <Fact label={t('trips.fields.vehicle')}>{data.vehicleNote ?? '—'}</Fact>
            <Fact label={t('trips.columns.stops')}>{formatters.number(data.stopCount)}</Fact>
            {data.dispatchedAt ? (
              <Fact label={t('trips.dispatchedAt')}>
                <DateTimeText value={data.dispatchedAt} />
              </Fact>
            ) : null}
          </dl>
        </CardContent>
      </Card>

      <section aria-label={t('trips.stops')} className="grid gap-3">
        <h2 className="text-lg font-semibold">{t('trips.stops')}</h2>
        {data.deliveries.length === 0 ? (
          <Alert variant="warning">{t('trips.noStops')}</Alert>
        ) : (
          <ol className="grid gap-4">
            {[...data.deliveries]
              .sort((a, b) => a.stopSequence - b.stopSequence)
              .map((delivery) => (
                <StopCard
                  key={delivery.id}
                  delivery={delivery}
                  showStatus={!planned}
                  canReadOrders={canReadOrders}
                  showOutcome={!planned && delivery.status !== 'PENDING'}
                  highlighted={unresolved.includes(delivery.id)}
                />
              ))}
          </ol>
        )}
      </section>

      {planned && canManage && dialog === 'edit' ? (
        <EditTripDialog trip={data} open onOpenChange={(open) => setDialog(open ? 'edit' : null)} />
      ) : null}
      {planned && canManage && dialog === 'orders' ? (
        <TripOrdersDialog
          trip={data}
          open
          onOpenChange={(open) => setDialog(open ? 'orders' : null)}
        />
      ) : null}
      <ConfirmDialog
        open={dialog === 'dispatch'}
        onOpenChange={(open) => setDialog(open ? 'dispatch' : null)}
        title={t('trips.dispatch.title', { trip: data.tripNo })}
        description={t('trips.dispatch.body', { count: data.stopCount })}
        confirmLabel={t('trips.dispatch.confirm')}
        loading={dispatch.isPending}
        onConfirm={() => void runDispatch()}
      />
      <ConfirmDialog
        open={dialog === 'returned'}
        onOpenChange={(open) => setDialog(open ? 'returned' : null)}
        title={t('trips.returned.title', { trip: data.tripNo })}
        description={t('trips.returned.body')}
        confirmLabel={t('trips.returned.confirm')}
        loading={markReturned.isPending}
        onConfirm={() => void runMarkReturned()}
      />
      <ConfirmDialog
        open={dialog === 'cancel'}
        onOpenChange={(open) => setDialog(open ? 'cancel' : null)}
        title={t('trips.cancel.title', { trip: data.tripNo })}
        description={t('trips.cancel.body')}
        confirmLabel={t('trips.cancel.confirm')}
        cancelLabel={t('trips.cancel.keep')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => void runCancel()}
      />
    </div>
  );
}
