import { useListOrdersInfinite, type OrderSummary } from '@distributor/api-client';
import { usePermission } from '../../auth/use-permission';
import { pageOptions, useAllPages } from '../../lib/pagination';

/** PACKED orders of one route, the ones a trip can carry (needs orders.read). */
export const usePackedOrders = (routeId: string) => {
  const { allowed } = usePermission('orders.read');
  const all = useAllPages(
    useListOrdersInfinite(
      { status: 'PACKED', routeId, limit: 100 },
      { query: { ...pageOptions, enabled: allowed === true && routeId !== '' } },
    ),
  );
  return { ...all, canRead: allowed !== false };
};

/** One selectable order of the list below; `orderNo` is what the person recognises it by. */
export interface PickableOrder {
  id: string;
  orderNo: string;
  retailerName: string;
  /** False when the order is on the trip but no longer PACKED. */
  packed: boolean;
}

export const pickableOf = (order: OrderSummary): PickableOrder => ({
  id: order.id,
  orderNo: order.orderNo ?? order.id.slice(0, 8),
  retailerName: order.retailer.name,
  packed: true,
});
