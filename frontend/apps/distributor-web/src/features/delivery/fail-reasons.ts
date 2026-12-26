import type { DeliveryFailureReason } from '@distributor/api-client';

export const FAILURE_REASONS: readonly DeliveryFailureReason[] = [
  'SHOP_CLOSED',
  'RETAILER_REFUSED',
  'NO_PAYMENT',
  'ADDRESS_NOT_FOUND',
  'VEHICLE_ISSUE',
  'OTHER',
] as const;
