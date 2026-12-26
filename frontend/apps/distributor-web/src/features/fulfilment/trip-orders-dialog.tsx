import { invalidateApiPath, useReplaceTripOrders, type Trip } from '@distributor/api-client';
import { Alert, FormDialog, notifySuccess, useErrorMessage } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { orderIdsOf, tripOrderCode, type TripOrderCode } from './fulfilment-errors';
import { PackedOrderList, PackedOrdersUnavailable } from './packed-orders';
import { pickableOf, usePackedOrders, type PickableOrder } from './use-packed-orders';
import { withoutOrders } from './trip-logic';
import { TripOrderProblem } from './trip-order-problem';

/** PUT /delivery-trips/{id}/orders: replace the order set of a PLANNED trip. */
export function TripOrdersDialog({
  trip,
  open,
  onOpenChange,
}: {
  trip: Trip;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const packed = usePackedOrders(trip.routeId);
  const replace = useReplaceTripOrders();
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    new Set(trip.deliveries.map((delivery) => delivery.orderId)),
  );
  const [empty, setEmpty] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [orderProblem, setOrderProblem] = useState<{
    code: TripOrderCode;
    orderIds: string[];
  } | null>(null);

  // Orders already on the trip stay listed even when they are no longer PACKED (flagged).
  const orders = useMemo<PickableOrder[]>(() => {
    const onTrip: PickableOrder[] = trip.deliveries.map((delivery) => ({
      id: delivery.orderId,
      orderNo: delivery.orderNo,
      retailerName: delivery.retailer.name,
      packed: delivery.orderStatus === 'PACKED',
    }));
    const known = new Set(onTrip.map((order) => order.id));
    return [...onTrip, ...packed.items.map(pickableOf).filter((order) => !known.has(order.id))];
  }, [trip.deliveries, packed.items]);
  const labels = useMemo(() => new Map(orders.map((order) => [order.id, order.orderNo])), [orders]);

  const submit = async () => {
    const orderIds = orders.filter((order) => selected.has(order.id)).map((order) => order.id);
    if (orderIds.length === 0) {
      setEmpty(true);
      return;
    }
    setProblem(null);
    setOrderProblem(null);
    try {
      await replace.mutateAsync({ id: trip.id, data: { orderIds } });
      await invalidateApiPath(queryClient, '/api/v1/delivery-trips');
      notifySuccess(t('trips.orders.done'));
      onOpenChange(false);
    } catch (error) {
      const code = tripOrderCode(error);
      if (code) setOrderProblem({ code, orderIds: orderIdsOf(error) });
      else setProblem(describe(error));
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('trips.orders.dialogTitle', { trip: trip.tripNo })}
      description={t('trips.orders.dialogBody')}
      formId={formId}
      submitLabel={t('trips.orders.save')}
      loading={replace.isPending}
    >
      <form
        id={formId}
        noValidate
        className="grid max-h-[60vh] gap-4 overflow-y-auto"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <PackedOrdersUnavailable canRead={packed.canRead} />
        <PackedOrderList
          orders={orders}
          selected={selected}
          flagged={new Set(orderProblem?.orderIds ?? [])}
          isLoading={packed.isLoading && orders.length === 0}
          onChange={(next) => {
            setSelected(next);
            setEmpty(false);
          }}
        />
        {empty ? (
          <p className="text-sm font-medium text-destructive">{t('trips.orders.needOne')}</p>
        ) : null}
        {orderProblem ? (
          <TripOrderProblem
            code={orderProblem.code}
            orderIds={orderProblem.orderIds}
            labels={labels}
            onRemove={() => {
              setSelected(new Set(withoutOrders([...selected], orderProblem.orderIds)));
              setOrderProblem(null);
            }}
          />
        ) : null}
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      </form>
    </FormDialog>
  );
}
