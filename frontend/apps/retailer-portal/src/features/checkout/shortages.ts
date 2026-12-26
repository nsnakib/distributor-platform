import type { ApiError, PortalCart } from '@distributor/api-client';

export interface Shortage {
  productId: string;
  name: string;
  requestedBase: number;
  availableBase: number;
}

/** Short products from a `STOCK_INSUFFICIENT` answer (`errors[].data`), named from the cart. */
export const shortagesOf = (error: ApiError, cart: PortalCart): Shortage[] =>
  error.fieldErrors.flatMap((fieldError) => {
    const data = fieldError.data;
    if (fieldError.code !== 'STOCK_INSUFFICIENT' || !data) return [];
    const { productId, requestedBase, availableBase } = data as Record<string, unknown>;
    if (
      typeof productId !== 'string' ||
      typeof requestedBase !== 'number' ||
      typeof availableBase !== 'number'
    ) {
      return [];
    }
    const name = cart.lines.find((line) => line.productId === productId)?.productName ?? productId;
    return [{ productId, name, requestedBase, availableBase }];
  });
