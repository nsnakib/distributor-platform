import {
  approveOrder,
  cancelOrder,
  ifMatch,
  invalidateApiPath,
  rejectOrder,
  type Order,
} from '@distributor/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

/** What an action needs to know about the order it works on. */
export interface OrderRef {
  id: string;
  version: number;
}

export type ReasonAction = 'approve' | 'reject' | 'cancel';

/**
 * Approve, reject and cancel. The `If-Match` of the version the user looked at is sent so that a
 * changed order answers 412 instead of being decided on stale data (API design 7.3). Every
 * success refreshes all order lists and details.
 */
export const useOrderActions = () => {
  const queryClient = useQueryClient();
  return useMemo(() => {
    const finish = async (order: Order): Promise<Order> => {
      await invalidateApiPath(queryClient, '/api/v1/orders');
      return order;
    };
    return {
      approve: async (ref: OrderRef, note: string): Promise<Order> =>
        finish(
          (
            await approveOrder(ref.id, note ? { note } : {}, undefined, {
              headers: { 'If-Match': ifMatch(ref.version) },
            })
          ).data,
        ),
      reject: async (ref: OrderRef, reason: string): Promise<Order> =>
        finish(
          (
            await rejectOrder(ref.id, { reason }, undefined, {
              headers: { 'If-Match': ifMatch(ref.version) },
            })
          ).data,
        ),
      cancel: async (ref: OrderRef, reason: string): Promise<Order> =>
        finish(
          (
            await cancelOrder(ref.id, reason ? { reason } : {}, undefined, {
              headers: { 'If-Match': ifMatch(ref.version) },
            })
          ).data,
        ),
    };
  }, [queryClient]);
};
