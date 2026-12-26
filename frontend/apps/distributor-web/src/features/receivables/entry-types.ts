import type { ReceivableEntryType } from '@distributor/api-client';

export const ENTRY_TYPES: readonly ReceivableEntryType[] = [
  'OPENING_BALANCE',
  'INVOICE',
  'PAYMENT',
  'CREDIT_NOTE',
  'ADJUSTMENT',
] as const;
