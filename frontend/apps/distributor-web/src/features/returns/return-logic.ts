import type { Return, ReturnLine, ReturnStatus } from '@distributor/api-client';

export const RETURN_STATUSES: readonly ReturnStatus[] = [
  'REQUESTED',
  'APPROVED',
  'RECEIVED',
  'REJECTED',
] as const;

export const RETURN_SOURCES = ['PORTAL', 'VISIT', 'COUNTER'] as const;
export type ReturnSourceName = (typeof RETURN_SOURCES)[number];

/** The statuses named in a comma separated `status` filter, in list order, without unknown words. */
export const parseStatusFilter = (text: string): ReturnStatus[] => {
  const wanted = new Set(text.split(',').map((part) => part.trim()));
  return RETURN_STATUSES.filter((status) => wanted.has(status));
};

/** The `status` query value for a set of statuses; empty when nothing is chosen. */
export const statusFilterValue = (statuses: readonly string[]): string =>
  RETURN_STATUSES.filter((status) => statuses.includes(status)).join(',');

export const sourceOf = (text: string | undefined): ReturnSourceName | undefined =>
  RETURN_SOURCES.find((source) => source === text);

/** Credit of the whole return in minor units (sum of the line credits). */
export const creditTotalMinor = (lines: readonly Pick<ReturnLine, 'lineCreditMinor'>[]): number =>
  lines.reduce((sum, line) => sum + line.lineCreditMinor, 0);

export const damagedLinesOf = (ret: Pick<Return, 'lines'>): ReturnLine[] =>
  ret.lines.filter((line) => line.condition === 'DAMAGED');

/** Actions a return in `status` can take; the API stays the authority. */
export const returnActions = (
  status: ReturnStatus,
): { approve: boolean; reject: boolean; receive: boolean } => ({
  approve: status === 'REQUESTED',
  reject: status === 'REQUESTED',
  receive: status === 'APPROVED',
});

/** What may still come back on an order line: delivered minus what earlier returns already claim. */
export const returnableBase = (deliveredBase: number, alreadyReturnedBase: number): number =>
  Math.max(0, deliveredBase - alreadyReturnedBase);

/** Quantity already claimed per order line by returns that are not rejected. */
export const alreadyReturnedByLine = (
  returns: readonly Pick<Return, 'status' | 'lines'>[],
): Map<string, number> => {
  const claimed = new Map<string, number>();
  for (const ret of returns) {
    if (ret.status === 'REJECTED') continue;
    for (const line of ret.lines) {
      claimed.set(line.orderLineId, (claimed.get(line.orderLineId) ?? 0) + line.quantityBase);
    }
  }
  return claimed;
};

export interface RecordLineDraft {
  /** Typed text; empty means "not returned". */
  quantity: string;
  condition: 'GOOD' | 'DAMAGED';
}

export type QuantityProblem = 'invalid' | 'tooMany';

/** Parse a typed base quantity: empty is fine (line not returned), otherwise a whole number >= 1. */
export const checkQuantity = (
  text: string,
  max: number,
): { value: number | null; problem?: QuantityProblem } => {
  const trimmed = text.trim();
  if (trimmed === '') return { value: null };
  if (!/^\d+$/.test(trimmed)) return { value: null, problem: 'invalid' };
  const value = Number(trimmed);
  if (value < 1) return { value: null, problem: 'invalid' };
  if (value > max) return { value, problem: 'tooMany' };
  return { value };
};

/** Statuses of an order that can take a return (API design 6.14). */
export const canRecordReturn = (status: string): boolean =>
  status === 'DELIVERED' || status === 'PARTIALLY_DELIVERED';
