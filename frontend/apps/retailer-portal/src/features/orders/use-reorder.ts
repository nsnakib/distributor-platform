import {
  getGetPortalCartQueryKey,
  tenantQueryKey,
  useReorderPortalOrder,
} from '@distributor/api-client';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { usePortalErrors } from '../../lib/use-portal-errors';

/** "Order again": copies the order's paid lines into the cart at today's prices, then opens it. */
export const useReorder = () => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { message } = usePortalErrors();
  const reorder = useReorderPortalOrder();
  const [error, setError] = useState<string | null>(null);
  return {
    error,
    pendingId: reorder.isPending ? reorder.variables.id : null,
    run: async (id: string) => {
      setError(null);
      try {
        const response = await reorder.mutateAsync({ id });
        queryClient.setQueryData(tenantQueryKey(getGetPortalCartQueryKey()), response);
        await navigate('/cart', {
          state: { skipped: response.data.skippedProductIds?.length ?? 0 },
        });
      } catch (caught) {
        setError(message(caught));
      }
    },
  };
};
