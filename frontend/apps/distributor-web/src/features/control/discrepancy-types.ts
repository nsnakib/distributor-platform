import { DiscrepancyResolution, DiscrepancyType } from '@distributor/api-client';

export const DISCREPANCY_TYPES: readonly DiscrepancyType[] = Object.values(DiscrepancyType);
export const DISCREPANCY_RESOLUTIONS: readonly DiscrepancyResolution[] =
  Object.values(DiscrepancyResolution);
export const DISCREPANCY_STATUSES = ['OPEN', 'RESOLVED'] as const;

/** Where the record a discrepancy points at can be opened (null: no screen for it). */
export const referenceLink = (
  refType: string | null,
  refId: string | null,
): { to: string; permission: string } | null => {
  if (!refType || !refId) return null;
  switch (refType) {
    case 'PICK_TASK':
      return { to: `/pick-tasks/${refId}`, permission: 'picking.perform' };
    case 'TRIP':
      return { to: `/trips/${refId}`, permission: 'trips.read' };
    case 'RETURN':
      return { to: `/returns/${refId}`, permission: 'orders.read' };
    case 'RETAILER':
      return { to: `/receivables/balances/${refId}`, permission: 'receivables.read' };
    case 'ADJUSTMENT_REQUEST':
      return { to: '/stock/adjustments', permission: 'stock.read' };
    default:
      return null;
  }
};
