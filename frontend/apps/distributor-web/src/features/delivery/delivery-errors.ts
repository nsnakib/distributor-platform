import { isApiError } from '@distributor/api-client';

/** Delivery ids a DELIVERIES_UNRESOLVED refusal names in `data.deliveryIds`. */
export const deliveryIdsOf = (error: unknown): string[] => {
  const value = isApiError(error) ? error.problem?.data?.deliveryIds : undefined;
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
};
