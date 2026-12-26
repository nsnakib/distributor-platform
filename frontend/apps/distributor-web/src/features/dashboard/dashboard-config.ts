/** Pending-work counters the API sends (`pendingWork`) and the page each one opens. */
export const PENDING_WORK = [
  { key: 'ordersOnHold', to: '/orders?status=ON_HOLD', permission: 'orders.read' },
  {
    key: 'paymentsToVerify',
    to: '/payments?status=PENDING_VERIFICATION',
    permission: 'receivables.read',
  },
  {
    key: 'receivableAdjustments',
    to: '/receivables/adjustments?status=PENDING',
    permission: 'receivables.read',
  },
  { key: 'stockAdjustments', to: '/stock/adjustments?status=PENDING', permission: 'stock.read' },
  { key: 'returnsToDecide', to: '/returns?status=REQUESTED', permission: 'orders.read' },
  { key: 'openDiscrepancies', to: '/discrepancies?status=OPEN', permission: 'discrepancies.read' },
] as const;

export const DASHBOARD_REFRESH_MS = 60_000;
