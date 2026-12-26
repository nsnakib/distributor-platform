import type { TripLine } from '@distributor/api-client';
import { parseWholeNumber } from '../stock/quantity';
import type { ConfirmPayload } from './offline/types';

/** What the driver typed for one paid line: how much was handed over, missing or refused. */
export interface LineDraft {
  delivered: string;
  short: string;
  refused: string;
  reason: string;
}

export type QuantityField = 'delivered' | 'short' | 'refused';

/** Everything delivered, nothing short or refused: the usual case, so one tap confirms. */
export const initialDraft = (line: TripLine): LineDraft => ({
  delivered: String(line.quantityBase),
  short: '0',
  refused: '0',
  reason: '',
});

const amount = (text: string): number | null =>
  text.trim() === '' ? null : parseWholeNumber(text);

export interface LineBalance {
  /** `null` while a field is empty or not a whole number. */
  sum: number | null;
  /** Dispatched minus the sum (positive: still to account for; negative: too many). */
  difference: number | null;
  ok: boolean;
}

/** Live check that delivered + short + refused equals what was loaded (422 on the server). */
export const lineBalance = (line: TripLine, draft: LineDraft): LineBalance => {
  const parts = [amount(draft.delivered), amount(draft.short), amount(draft.refused)];
  if (parts.some((part) => part === null)) return { sum: null, difference: null, ok: false };
  const sum = parts.reduce<number>((total, part) => total + (part ?? 0), 0);
  return { sum, difference: line.quantityBase - sum, ok: sum === line.quantityBase };
};

/** Paid lines the driver counts; free lines follow from the paid ones (the server recalculates). */
export const paidLines = (lines: readonly TripLine[]): TripLine[] =>
  lines.filter((line) => !line.isFree);

export const freeLines = (lines: readonly TripLine[]): TripLine[] =>
  lines.filter((line) => line.isFree);

/** Orders of the lines that do not add up yet. */
export const unbalancedLines = (
  lines: readonly TripLine[],
  drafts: Readonly<Record<string, LineDraft>>,
): string[] =>
  paidLines(lines)
    .filter((line) => !lineBalance(line, drafts[line.orderLineId] ?? initialDraft(line)).ok)
    .map((line) => line.orderLineId);

/** Typing short or refused fills delivered with the rest, so the usual shortage is one entry. */
export const withField = (
  line: TripLine,
  draft: LineDraft,
  field: QuantityField,
  value: string,
): LineDraft => {
  const next = { ...draft, [field]: value };
  if (field === 'delivered') return next;
  const short = amount(next.short);
  const refused = amount(next.refused);
  if (short === null || refused === null) return next;
  return { ...next, delivered: String(Math.max(0, line.quantityBase - short - refused)) };
};

/** One step up or down, never below zero or above the loaded quantity. */
export const stepField = (
  line: TripLine,
  draft: LineDraft,
  field: QuantityField,
  delta: 1 | -1,
): LineDraft => {
  const current = amount(draft[field]) ?? 0;
  const value = Math.min(line.quantityBase, Math.max(0, current + delta));
  return withField(line, draft, field, String(value));
};

/**
 * The CONFIRM payload. Free lines go with everything delivered: the server recalculates them
 * from the paid lines (buy X get Y after shortages) and answers with the corrected truth.
 */
export const toConfirmPayload = (
  lines: readonly TripLine[],
  drafts: Readonly<Record<string, LineDraft>>,
  receivedBy: string,
): ConfirmPayload => {
  const name = receivedBy.trim();
  return {
    ...(name !== '' ? { receivedBy: name } : {}),
    lines: lines.map((line) => {
      if (line.isFree) {
        return {
          orderLineId: line.orderLineId,
          deliveredBase: line.quantityBase,
          shortBase: 0,
          refusedBase: 0,
        };
      }
      const draft = drafts[line.orderLineId] ?? initialDraft(line);
      const reason = draft.reason.trim();
      return {
        orderLineId: line.orderLineId,
        deliveredBase: amount(draft.delivered) ?? 0,
        shortBase: amount(draft.short) ?? 0,
        refusedBase: amount(draft.refused) ?? 0,
        ...(reason !== '' ? { reason } : {}),
      };
    }),
  };
};

/** PARTIALLY_DELIVERED when anything stayed on the vehicle, else DELIVERED (shown until sync). */
export const optimisticStatus = (
  payload: ConfirmPayload,
  lines: readonly TripLine[],
): 'DELIVERED' | 'PARTIALLY_DELIVERED' =>
  paidLines(lines).every((line) => {
    const entered = payload.lines.find((candidate) => candidate.orderLineId === line.orderLineId);
    return entered?.deliveredBase === line.quantityBase;
  })
    ? 'DELIVERED'
    : 'PARTIALLY_DELIVERED';
