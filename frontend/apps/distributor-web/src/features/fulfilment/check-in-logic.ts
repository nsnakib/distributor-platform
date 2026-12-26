import {
  isApiError,
  type Return,
  type TripCheckIn,
  type TripCheckInExpected,
  type TripCheckInRequest,
} from '@distributor/api-client';

export type Decision = 'APPROVE' | 'REJECT';
export type Condition = 'GOOD' | 'DAMAGED';

/** What the manager has entered so far; everything is text or absent until it is chosen. */
export interface CheckInDraft {
  /** Typed count per product id (empty text = not counted yet). */
  counts: Readonly<Record<string, string>>;
  /** Decision per return id (absent = undecided). */
  decisions: Readonly<Record<string, Decision | undefined>>;
  /** Condition chosen per return line id (absent = what the driver recorded). */
  conditions: Readonly<Record<string, Condition | undefined>>;
}

export const EMPTY_DRAFT: CheckInDraft = { counts: {}, decisions: {}, conditions: {} };

/** A whole number >= 0 from typed text, or `null` when empty or not a number. */
export const parseCount = (text: string | undefined): number | null => {
  const trimmed = (text ?? '').trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
};

/** Counted minus expected; `null` while nothing valid is typed. */
export const varianceOf = (expectedBackBase: number, text: string | undefined): number | null => {
  const counted = parseCount(text);
  return counted === null ? null : counted - expectedBackBase;
};

export type VarianceKind = 'pending' | 'match' | 'short' | 'over';

export const varianceKind = (variance: number | null): VarianceKind =>
  variance === null ? 'pending' : variance === 0 ? 'match' : variance < 0 ? 'short' : 'over';

/** The condition a line will be received with: the manager's choice, else the driver's record. */
export const conditionOf = (
  draft: CheckInDraft,
  line: { id: string; condition: Condition },
): Condition => draft.conditions[line.id] ?? line.condition;

/** Returns the driver collected at the door that still wait for a decision (REQUESTED). */
export const openReturns = (sheet: Pick<TripCheckIn, 'returns'>): Return[] =>
  sheet.returns.filter((ret) => ret.status === 'REQUESTED');

export interface Missing {
  productIds: string[];
  returnIds: string[];
}

/** Products without a valid count and open returns without a decision. */
export const missingOf = (
  sheet: Pick<TripCheckIn, 'expected' | 'returns'>,
  draft: CheckInDraft,
): Missing => ({
  productIds: sheet.expected
    .filter((row) => parseCount(draft.counts[row.productId]) === null)
    .map((row) => row.productId),
  returnIds: openReturns(sheet)
    .filter((ret) => draft.decisions[ret.id] === undefined)
    .map((ret) => ret.id),
});

export const isComplete = (missing: Missing): boolean =>
  missing.productIds.length === 0 && missing.returnIds.length === 0;

export interface CheckInSummary {
  /** Products whose count differs from the expectation. */
  differing: number;
  approved: number;
  rejected: number;
}

export const summarize = (
  sheet: Pick<TripCheckIn, 'expected' | 'returns'>,
  draft: CheckInDraft,
): CheckInSummary => {
  const differing = sheet.expected.filter((row) => {
    const variance = varianceOf(row.expectedBackBase, draft.counts[row.productId]);
    return variance !== null && variance !== 0;
  }).length;
  const decisions = openReturns(sheet).map((ret) => draft.decisions[ret.id]);
  return {
    differing,
    approved: decisions.filter((decision) => decision === 'APPROVE').length,
    rejected: decisions.filter((decision) => decision === 'REJECT').length,
  };
};

/**
 * The check-in body: a count for every expected product and a decision for every open return.
 * Approved returns carry the condition of each line; a rejected return needs no lines.
 * Call only when `isComplete(missingOf(...))`.
 */
export const buildCheckInRequest = (
  sheet: Pick<TripCheckIn, 'expected' | 'returns'>,
  draft: CheckInDraft,
): TripCheckInRequest => ({
  lines: sheet.expected.map((row) => ({
    productId: row.productId,
    countedBase: parseCount(draft.counts[row.productId]) ?? 0,
  })),
  returns: openReturns(sheet).flatMap((ret) => {
    const decision = draft.decisions[ret.id];
    if (decision === undefined) return [];
    return [
      decision === 'APPROVE'
        ? {
            returnId: ret.id,
            decision,
            lines: ret.lines.map((line) => ({
              returnLineId: line.id,
              condition: conditionOf(draft, line),
            })),
          }
        : { returnId: ret.id, decision },
    ];
  }),
});

/** Cause chips of a row in a stable order, without zero or unknown-empty entries. */
export const REASON_ORDER = [
  'SHORT',
  'REFUSED',
  'DAMAGED',
  'FAILED_STOP',
  'NOT_DELIVERED',
] as const;

export const reasonChips = (row: Pick<TripCheckInExpected, 'byReason'>): [string, number][] => {
  const known = REASON_ORDER.filter((key) => (row.byReason[key] ?? 0) > 0).map(
    (key): [string, number] => [key, row.byReason[key] ?? 0],
  );
  const other = Object.entries(row.byReason).filter(
    ([key, value]) => value > 0 && !(REASON_ORDER as readonly string[]).includes(key),
  );
  return [...known, ...other];
};

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

/** Ids a TRIP_CHECK_IN_INCOMPLETE refusal names; `null` for any other error. */
export const incompleteOf = (error: unknown): Missing | null => {
  if (!isApiError(error) || error.code !== 'TRIP_CHECK_IN_INCOMPLETE') return null;
  const data = error.problem?.data ?? {};
  return { productIds: strings(data.missingProductIds), returnIds: strings(data.missingReturnIds) };
};

/** Delivery ids a DELIVERIES_UNRESOLVED refusal names in `data.deliveryIds`. */
export const unresolvedDeliveryIds = (error: unknown): string[] =>
  isApiError(error) && error.code === 'DELIVERIES_UNRESOLVED'
    ? strings(error.problem?.data?.deliveryIds)
    : [];
