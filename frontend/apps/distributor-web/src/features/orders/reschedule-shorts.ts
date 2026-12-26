import { isApiError } from '@distributor/api-client';

export interface RescheduleShort {
  productId: string;
  requestedBase: number | undefined;
  availableBase: number;
}

/** Products the re-reservation could not cover (`errors[].data` of 422 STOCK_INSUFFICIENT). */
export const rescheduleShortsOf = (error: unknown): RescheduleShort[] => {
  if (!isApiError(error) || error.code !== 'STOCK_INSUFFICIENT') return [];
  const shorts: RescheduleShort[] = [];
  for (const entry of error.fieldErrors) {
    const productId = entry.data?.productId;
    const available = entry.data?.availableBase;
    const requested = entry.data?.requestedBase;
    if (typeof productId !== 'string') continue;
    shorts.push({
      productId,
      requestedBase: typeof requested === 'number' ? requested : undefined,
      availableBase: typeof available === 'number' ? Math.max(0, available) : 0,
    });
  }
  return shorts;
};
