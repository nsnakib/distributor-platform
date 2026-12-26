import { PaymentRecordMethod, PaymentSource, PaymentStatus } from '@distributor/api-client';

export const PAYMENT_STATUSES: readonly PaymentStatus[] = Object.values(PaymentStatus);
export const PAYMENT_SOURCES: readonly PaymentSource[] = Object.values(PaymentSource);
export const PAYMENT_METHODS: readonly PaymentRecordMethod[] = Object.values(PaymentRecordMethod);

/** Everything a payment decision changes: payments, the ledger, balances and the dashboard. */
export const PAYMENT_REFRESH_PATHS = [
  '/api/v1/payments',
  '/api/v1/receivables',
  '/api/v1/dashboard',
] as const;
