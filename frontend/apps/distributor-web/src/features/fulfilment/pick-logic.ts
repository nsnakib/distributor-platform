import type { PickRecord, PickTaskLine, ShortReason } from '@distributor/api-client';
import { parseWholeNumber } from '../stock/quantity';

/** Reasons a person can give when less than required was picked (API design 6.11). */
export const SHORT_REASONS: readonly ShortReason[] = [
  'OUT_OF_STOCK',
  'DAMAGED',
  'NOT_FOUND',
  'OTHER',
] as const;

/** What the picker typed for one line, before it is recorded. */
export interface LineDraft {
  quantity: string;
  reason: ShortReason | '';
  note: string;
}

export type DraftIssue = 'quantityRequired' | 'quantityInvalid' | 'exceeds' | 'reasonRequired';

/** Start from what the server already recorded (an empty quantity when nothing was recorded). */
export const draftOf = (line: PickTaskLine): LineDraft => ({
  quantity: line.quantityPickedBase === null ? '' : String(line.quantityPickedBase),
  reason: line.shortReason ?? '',
  note: '',
});

/** Picked quantity typed in the draft, or `null` when it is empty or not a whole number. */
export const draftQuantity = (draft: LineDraft): number | null =>
  draft.quantity.trim() === '' ? null : parseWholeNumber(draft.quantity);

/** True when the draft records less than the line asks for. */
export const isShort = (line: PickTaskLine, draft: LineDraft): boolean => {
  const quantity = draftQuantity(draft);
  return quantity !== null && quantity < line.quantityToPickBase;
};

/** Why the draft cannot be recorded yet, or `null` when it can. */
export const draftIssue = (line: PickTaskLine, draft: LineDraft): DraftIssue | null => {
  if (draft.quantity.trim() === '') return 'quantityRequired';
  const quantity = parseWholeNumber(draft.quantity);
  if (quantity === null) return 'quantityInvalid';
  if (quantity > line.quantityToPickBase) return 'exceeds';
  if (quantity < line.quantityToPickBase && draft.reason === '') return 'reasonRequired';
  return null;
};

/** True when the draft differs from what the server recorded (an unsaved edit). */
export const isDirty = (line: PickTaskLine, draft: LineDraft): boolean => {
  const recorded = line.quantityPickedBase === null ? '' : String(line.quantityPickedBase);
  if (draft.quantity.trim() !== recorded) return true;
  return isShort(line, draft) && draft.reason !== (line.shortReason ?? '');
};

/** Body of `POST /pick-tasks/{id}/lines/{lineId}/pick`; the reason only goes with a short line. */
export const recordOf = (line: PickTaskLine, draft: LineDraft): PickRecord => {
  const quantity = draftQuantity(draft) ?? 0;
  const note = draft.note.trim();
  return {
    quantityPickedBase: quantity,
    ...(quantity < line.quantityToPickBase && draft.reason !== ''
      ? { shortReason: draft.reason }
      : {}),
    ...(note !== '' ? { note } : {}),
  };
};

/** The same quantity one step up or down, never below zero or above what is required. */
export const stepQuantity = (line: PickTaskLine, draft: LineDraft, delta: 1 | -1): string => {
  const current = draftQuantity(draft) ?? (delta === 1 ? 0 : line.quantityToPickBase);
  return String(Math.min(line.quantityToPickBase, Math.max(0, current + delta)));
};

/** Lines without a recorded quantity. */
export const unrecordedLines = (lines: readonly PickTaskLine[]): PickTaskLine[] =>
  lines.filter((line) => line.quantityPickedBase === null);

/** Recorded lines that came in below the required quantity. */
export const shortLines = (
  lines: readonly PickTaskLine[],
): { line: PickTaskLine; shortBase: number }[] =>
  lines.flatMap((line) =>
    line.quantityPickedBase !== null && line.quantityPickedBase < line.quantityToPickBase
      ? [{ line, shortBase: line.quantityToPickBase - line.quantityPickedBase }]
      : [],
  );

const normalise = (code: string): string => code.trim().toLowerCase();

/**
 * The line a scanned code belongs to. A code matches a SKU or one of the product's barcodes
 * (`barcodes` by product id). Several lines can share a product (a paid and a free line): the
 * first one still to be completed wins, so scanning the same code again moves on.
 */
export const findLineForCode = (
  lines: readonly PickTaskLine[],
  code: string,
  barcodes: ReadonlyMap<string, readonly string[]> = new Map(),
): PickTaskLine | undefined => {
  const wanted = normalise(code);
  if (wanted === '') return undefined;
  const matches = lines.filter(
    (line) =>
      normalise(line.sku) === wanted ||
      (barcodes.get(line.productId) ?? []).some((barcode) => normalise(barcode) === wanted),
  );
  return (
    matches.find(
      (line) =>
        line.quantityPickedBase === null || line.quantityPickedBase < line.quantityToPickBase,
    ) ?? matches[0]
  );
};
