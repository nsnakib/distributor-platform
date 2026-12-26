import { useGetPortalCart, type PortalCart } from '@distributor/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useSyncExternalStore } from 'react';
import { cartSyncFor, lineKey } from './cart-sync';

/**
 * The server-side cart plus its write queue. `quantityOf` already includes taps the server has
 * not confirmed yet, so steppers respond at once.
 */
export const useCart = () => {
  const queryClient = useQueryClient();
  const sync = cartSyncFor(queryClient);
  const state = useSyncExternalStore(sync.subscribe, sync.getSnapshot, sync.getSnapshot);
  const query = useGetPortalCart({ query: { select: (response) => response.data } });
  const cart: PortalCart | undefined = query.data;

  const quantityOf = useCallback(
    (productId: string, unitId: string): number => {
      const key = lineKey(productId, unitId);
      const pending = state.pending.get(key);
      if (pending !== undefined) return pending;
      return (
        cart?.lines.find((line) => line.productId === productId && line.unitId === unitId)
          ?.quantity ?? 0
      );
    },
    [state.pending, cart],
  );

  return {
    query,
    cart,
    quantityOf,
    setQuantity: (productId: string, unitId: string, quantity: number) =>
      sync.setQuantity(productId, unitId, quantity),
    saving: state.saving,
    error: state.error,
    dismissError: () => sync.dismissError(),
  };
};
