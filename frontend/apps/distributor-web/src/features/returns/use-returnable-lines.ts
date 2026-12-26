import {
  useGetDelivery,
  useListDeliveries,
  useListReturns,
  type Delivery,
  type DeliverySummary,
  type Return,
} from '@distributor/api-client';
import { useMemo } from 'react';
import { usePermission } from '../../auth/use-permission';
import { alreadyReturnedByLine, returnableBase } from './return-logic';

interface OrderLike {
  id: string;
  retailer: { id: string };
  lines: readonly { id: string; quantityBase: number }[];
}

/**
 * How much of each order line may still be returned: delivered minus what earlier (not rejected)
 * returns claim. The delivered quantity comes from the order's latest delivery attempt
 * (`trips.read`); without it the ordered quantity is the cap and the API has the last word
 * (`RETURN_QUANTITY_EXCEEDS_DELIVERED`).
 */
export const useReturnableLines = (order: OrderLike, enabled: boolean) => {
  const { allowed: canSeeDeliveries } = usePermission('trips.read');
  const deliveries = useListDeliveries(
    { retailerId: order.retailer.id, status: 'DELIVERED,PARTIALLY_DELIVERED', limit: 200 },
    {
      query: {
        enabled: enabled && canSeeDeliveries === true,
        select: (response) => response.data.items,
      },
    },
  );
  const latest = useMemo(() => {
    const own = (deliveries.data ?? []).filter(
      (delivery: DeliverySummary) => delivery.orderId === order.id,
    );
    return own.sort((a, b) => b.attemptNo - a.attemptNo)[0];
  }, [deliveries.data, order.id]);
  const delivery = useGetDelivery<Delivery>(latest?.id ?? '', {
    query: { enabled: enabled && latest !== undefined, select: (response) => response.data },
  });
  const returns = useListReturns<Return[]>(
    { orderId: order.id, limit: 200 },
    { query: { enabled, select: (response) => response.data.items } },
  );

  const loading =
    enabled &&
    (returns.isPending ||
      (canSeeDeliveries === true &&
        (deliveries.isPending || (latest !== undefined && delivery.isPending))));
  const claimed = useMemo(() => alreadyReturnedByLine(returns.data ?? []), [returns.data]);
  const deliveredByLine = useMemo(
    () =>
      new Map((delivery.data?.lines ?? []).map((line) => [line.orderLineId, line.deliveredBase])),
    [delivery.data],
  );
  const maxFor = (lineId: string, orderedBase: number): number => {
    const delivered = deliveredByLine.get(lineId);
    return returnableBase(delivered ?? orderedBase, claimed.get(lineId) ?? 0);
  };
  return { loading, maxFor, knownDelivered: deliveredByLine.size > 0 };
};
