import { isApiError } from '@distributor/api-client';

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

const dataOf = (error: unknown): Record<string, unknown> =>
  (isApiError(error) ? error.problem?.data : undefined) ?? {};

/** Order ids a TRIP_ORDER_* refusal names in `data.orderIds`. */
export const orderIdsOf = (error: unknown): string[] => strings(dataOf(error).orderIds);

/** Pick task line ids a PICK_LINES_INCOMPLETE refusal names in `data.lineIds`. */
export const lineIdsOf = (error: unknown): string[] => strings(dataOf(error).lineIds);

/** The most a line may take, from the `data.maxBase` of PICK_QUANTITY_EXCEEDS_REQUIRED. */
export const maxBaseOf = (error: unknown): number | undefined => {
  const value = dataOf(error).maxBase;
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
};

/** True when `error` is an API error with one of `codes`. */
export const hasCode = (error: unknown, ...codes: string[]): boolean =>
  isApiError(error) && codes.includes(error.code);

/** Refusals that name offending orders in `data.orderIds` (API design 8.6). */
export const TRIP_ORDER_CODES = [
  'TRIP_ORDER_NOT_PACKED',
  'TRIP_ORDER_ROUTE_MISMATCH',
  'TRIP_ORDER_WAREHOUSE_MISMATCH',
  'TRIP_ORDER_ALREADY_PLANNED',
] as const;
export type TripOrderCode = (typeof TRIP_ORDER_CODES)[number];

export const tripOrderCode = (error: unknown): TripOrderCode | undefined =>
  isApiError(error) ? TRIP_ORDER_CODES.find((code) => code === error.code) : undefined;
