import {
  ApiError,
  invalidateApiPath,
  useCancelPortalOrder,
  useGetPortalOrder,
  type PortalOrderDetail,
} from '@distributor/api-client';
import { Alert, Button, Card, CardContent, ConfirmDialog } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Gift, RotateCcw, Undo2 } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { QueryGate } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { notifySuccess } from '../../lib/notify';
import { useOnline } from '../../lib/use-online';
import { usePortalErrors } from '../../lib/use-portal-errors';
import { OrderTimeline } from './order-timeline';
import { OrderStatusChip } from './status';
import { useReorder } from './use-reorder';

/** Delivery states in the retailer's order wording (the delivery has its own status set). */
const DELIVERY_LABEL = {
  PENDING: 'DISPATCHED',
  DELIVERED: 'DELIVERED',
  PARTIALLY_DELIVERED: 'PARTIALLY_DELIVERED',
  FAILED: 'DELIVERY_FAILED',
} as const;

/** RP-ORD-02: where the order is, what is in it, and what can be done (cancel, reorder, return). */
export function OrderDetailPage() {
  const { id = '' } = useParams();
  const order = useGetPortalOrder(id, { query: { select: (response) => response.data } });
  return <QueryGate query={order}>{(data) => <OrderDetail order={data} />}</QueryGate>;
}

function OrderDetail({ order }: { order: PortalOrderDetail }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const online = useOnline();
  const queryClient = useQueryClient();
  const { message } = usePortalErrors();
  const cancel = useCancelPortalOrder();
  const reorder = useReorder();
  const [confirming, setConfirming] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const canCancel = order.allowedActions.includes('cancel');
  const canReturn = order.status === 'DELIVERED' || order.status === 'PARTIALLY_DELIVERED';

  const doCancel = async () => {
    setCancelError(null);
    try {
      await cancel.mutateAsync({ id: order.id });
      await invalidateApiPath(queryClient, '/api/v1/portal/orders');
      setConfirming(false);
      notifySuccess(t('portal.order.cancelled'));
    } catch (error) {
      setCancelError(message(error));
      // The order moved on (e.g. it was just confirmed): show its real state, no more cancel.
      if (error instanceof ApiError && error.code === 'ORDER_INVALID_TRANSITION') {
        await invalidateApiPath(queryClient, '/api/v1/portal/orders');
      }
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <p className="text-sm text-muted-foreground">{t('portal.order.heading')}</p>
        <h1 className="text-2xl font-semibold" dir="ltr">
          {order.orderNo ?? t('portal.orders.noNumber')}
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          <OrderStatusChip order={order} />
          <span className="text-sm text-muted-foreground">
            {display.dateTime(order.submittedAt ?? order.createdAt)}
          </span>
        </div>
      </div>

      {order.displayStatus === 'UNDER_REVIEW' ? (
        <Alert variant="info">{t('portal.placed.underReview')}</Alert>
      ) : null}
      {order.statusReason && (order.status === 'REJECTED' || order.status === 'DELIVERY_FAILED') ? (
        <Alert variant="warning" title={t('portal.order.reason')}>
          {order.statusReason}
        </Alert>
      ) : null}
      {reorder.error ? <Alert variant="destructive">{reorder.error}</Alert> : null}

      <Card>
        <CardContent className="p-4">
          <h2 className="mb-3 text-base font-semibold">{t('portal.order.tracking')}</h2>
          <OrderTimeline entries={order.timeline} displayStatus={order.displayStatus} />
          {order.requestedDeliveryDate ? (
            <p className="mt-2 text-sm">
              {t('portal.order.deliveryDate', { date: display.day(order.requestedDeliveryDate) })}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {order.delivery ? (
        <Card>
          <CardContent className="grid gap-1 p-4 text-sm">
            <h2 className="text-base font-semibold">{t('portal.order.delivery')}</h2>
            <p>
              {t(`portal.status.${DELIVERY_LABEL[order.delivery.status]}`)}
              {order.delivery.occurredAt ? ` · ${display.dateTime(order.delivery.occurredAt)}` : ''}
            </p>
            {order.delivery.invoiceNo && order.delivery.invoiceTotal ? (
              <p>
                {t('portal.order.invoice')}{' '}
                <span dir="ltr" className="font-medium">
                  {order.delivery.invoiceNo}
                </span>{' '}
                · {display.money(order.delivery.invoiceTotal)}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardContent className="grid gap-3 p-4">
          <h2 className="text-base font-semibold">{t('portal.order.items')}</h2>
          <ul className="grid gap-2 text-sm">
            {order.lines.map((line) => (
              <li key={line.id} className="flex items-start justify-between gap-3">
                <span className="flex items-start gap-1.5">
                  {line.isFree ? (
                    <Gift className="mt-0.5 size-4 text-success" aria-hidden="true" />
                  ) : null}
                  <span>
                    {line.productName} × {display.number(line.quantity)} {line.unitName}
                    {line.isFree ? ` (${t('portal.order.free')})` : ''}
                  </span>
                </span>
                <span className="shrink-0">{line.isFree ? '' : display.money(line.netAmount)}</span>
              </li>
            ))}
          </ul>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t pt-2 text-sm">
            {order.discountTotal.amountMinor > 0 ? (
              <>
                <dt className="text-muted-foreground">{t('portal.cart.discount')}</dt>
                <dd className="text-success">−{display.money(order.discountTotal)}</dd>
              </>
            ) : null}
            <dt className="text-base font-semibold">{t('portal.cart.total')}</dt>
            <dd className="text-base font-semibold">{display.money(order.total)}</dd>
          </dl>
          {order.note ? <p className="text-sm text-muted-foreground">{order.note}</p> : null}
        </CardContent>
      </Card>

      <div className="grid gap-2">
        <Button
          type="button"
          size="touch"
          loading={reorder.pendingId === order.id}
          disabled={!online}
          onClick={() => void reorder.run(order.id)}
        >
          <RotateCcw aria-hidden="true" />
          {t('portal.orders.reorder')}
        </Button>
        {canReturn ? (
          <Button asChild variant="outline" size="touch">
            <Link to={`/returns/new?orderId=${order.id}`}>
              <Undo2 aria-hidden="true" />
              {t('portal.order.requestReturn')}
            </Link>
          </Button>
        ) : null}
        {canCancel ? (
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="text-destructive"
            disabled={!online}
            onClick={() => {
              setCancelError(null);
              setConfirming(true);
            }}
          >
            {t('portal.order.cancel')}
          </Button>
        ) : null}
      </div>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('portal.order.cancelTitle')}
        description={cancelError ?? t('portal.order.cancelBody')}
        confirmLabel={t('portal.order.cancelConfirm')}
        cancelLabel={t('portal.order.cancelKeep')}
        destructive
        loading={cancel.isPending}
        onConfirm={() => void doCancel()}
      />
    </div>
  );
}
