import {
  invalidateApiPath,
  isApiError,
  useRescheduleOrder,
  type Order,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { rescheduleShortsOf } from './reschedule-shorts';

/**
 * FE-6.04: put a failed delivery back to PACKED for another trip. Two refusals have their own
 * guidance: the trip of the failed attempt is not checked in yet (409 ORDER_DELIVERY_RETURN_PENDING)
 * and the goods can no longer be reserved (422 STOCK_INSUFFICIENT, per product).
 */
export function RescheduleDialog({
  order,
  onClose,
  canSeeTrips,
}: {
  order: Pick<Order, 'id' | 'orderNo' | 'lines'>;
  onClose: () => void;
  canSeeTrips: boolean;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const reschedule = useRescheduleOrder();
  const idempotency = useFormIdempotencyKey();
  const [failure, setFailure] = useState<unknown>(null);

  const run = async () => {
    setFailure(null);
    try {
      await reschedule.mutateAsync({
        id: order.id,
        headers: { 'Idempotency-Key': idempotency.keyFor(order.id) },
      });
      idempotency.settle();
      await Promise.all([
        invalidateApiPath(queryClient, '/api/v1/orders'),
        invalidateApiPath(queryClient, '/api/v1/delivery-trips'),
        invalidateApiPath(queryClient, '/api/v1/deliveries'),
      ]);
      notifySuccess(t('orders.reschedule.done'));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setFailure(error);
    }
  };

  const code = isApiError(failure) ? failure.code : undefined;
  const shorts = rescheduleShortsOf(failure);
  const names = new Map(order.lines.map((line) => [line.productId, line.productName]));
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('orders.reschedule.title', { order: order.orderNo ?? '' })}</DialogTitle>
          <DialogDescription>{t('orders.reschedule.body')}</DialogDescription>
        </DialogHeader>
        {failure !== null ? (
          <Alert
            variant="destructive"
            title={
              code === 'ORDER_DELIVERY_RETURN_PENDING'
                ? t('orders.reschedule.notCheckedInTitle')
                : code === 'STOCK_INSUFFICIENT'
                  ? t('orders.reschedule.noStockTitle')
                  : undefined
            }
          >
            {code === 'ORDER_DELIVERY_RETURN_PENDING' ? (
              <div className="grid gap-2">
                <p>{t('orders.reschedule.notCheckedInBody')}</p>
                {canSeeTrips ? (
                  <Button asChild variant="outline" size="sm" className="w-fit">
                    <Link to="/trips?status=RETURNED">{t('orders.reschedule.openTrips')}</Link>
                  </Button>
                ) : null}
              </div>
            ) : code === 'STOCK_INSUFFICIENT' ? (
              <div className="grid gap-2">
                <p>{t('orders.reschedule.noStockBody')}</p>
                {shorts.length > 0 ? (
                  <ul className="grid gap-1">
                    {shorts.map((short) => (
                      <li
                        key={short.productId}
                        className="rounded-md border bg-background px-3 py-2"
                      >
                        <span className="font-medium">
                          {names.get(short.productId) ?? short.productId.slice(0, 8)}
                        </span>
                        <span className="block text-sm text-muted-foreground">
                          {t('orders.reschedule.shortLine', {
                            available: formatters.number(short.availableBase),
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : (
              describe(failure)
            )}
          </Alert>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button loading={reschedule.isPending} onClick={() => void run()}>
            {t('orders.reschedule.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
