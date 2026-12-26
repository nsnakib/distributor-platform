import { percentToBps, normalizeDigits } from '@distributor/ui';
import type { OrderCreate, OrderLineInput, Product } from '@distributor/api-client';
import { isUncertain } from './attempt-key';
import { reduceToAvailable, type NamedLine, type ShortLine } from './stock-shortage';

export interface DraftUnit {
  id: string;
  unitName: string;
  factorToBase: number;
}

export interface DraftLine {
  /** Stable key for React and for focus; not sent. */
  uid: string;
  productId: string;
  sku: string;
  name: string;
  unitId: string;
  /** Units of the product, kept so that a restored draft needs no refetch. */
  units: DraftUnit[];
  /** Typed text, validated when saving. */
  quantity: string;
  /** Manual discount as percent text ("2.5"); staff only. */
  discountPct: string;
}

export interface DraftRetailer {
  id: string;
  code: string;
  name: string;
}

/** The half-built order of a sales rep (D47), stored on the device. */
export interface OrderDraft {
  /** Sent as Idempotency-Key on `POST /orders`; created with the draft, reused on every retry. */
  idempotencyKey: string;
  /** JSON of the last create request; a different body needs a new key. */
  sentBody: string | null;
  routeId: string;
  retailer: DraftRetailer | null;
  warehouseId: string;
  note: string;
  requestedDeliveryDate: string;
  lines: DraftLine[];
  updatedAt: number;
}

export const newDraft = (): OrderDraft => ({
  idempotencyKey: crypto.randomUUID(),
  sentBody: null,
  routeId: '',
  retailer: null,
  warehouseId: '',
  note: '',
  requestedDeliveryDate: '',
  lines: [],
  updatedAt: Date.now(),
});

/** Nothing worth keeping on the device yet. */
export const isBlankDraft = (draft: OrderDraft): boolean =>
  draft.retailer === null &&
  draft.lines.length === 0 &&
  draft.note === '' &&
  draft.requestedDeliveryDate === '';

export const parseQuantity = (text: string): number | null => {
  const normalized = normalizeDigits(text.trim());
  if (!/^\d{1,7}$/.test(normalized)) return null;
  const value = Number(normalized);
  return value >= 1 && value <= 1_000_000 ? value : null;
};

/** Empty text is "no manual discount" (0); otherwise 0 to 100 % with at most two decimals. */
export const parseDiscountBps = (text: string): number | null => {
  if (text.trim() === '') return 0;
  const bps = percentToBps(text);
  return bps !== null && bps >= 0 && bps <= 10_000 ? bps : null;
};

export type LineProblem = 'quantity' | 'discount';

export interface DraftCheck {
  retailer: boolean;
  noLines: boolean;
  /** Problems per line index. */
  lines: Record<number, LineProblem>;
  ok: boolean;
}

export const checkDraft = (draft: OrderDraft): DraftCheck => {
  const lines: Record<number, LineProblem> = {};
  draft.lines.forEach((line, index) => {
    if (parseQuantity(line.quantity) === null) lines[index] = 'quantity';
    else if (parseDiscountBps(line.discountPct) === null) lines[index] = 'discount';
  });
  const retailer = draft.retailer === null;
  const noLines = draft.lines.length === 0;
  return { retailer, noLines, lines, ok: !retailer && !noLines && Object.keys(lines).length === 0 };
};

export const toLineInputs = (
  lines: readonly DraftLine[],
  withDiscount: boolean,
): OrderLineInput[] =>
  lines.map((line) => {
    const bps = withDiscount ? (parseDiscountBps(line.discountPct) ?? 0) : 0;
    return {
      productId: line.productId,
      unitId: line.unitId,
      quantity: parseQuantity(line.quantity) ?? 0,
      ...(bps > 0 ? { manualDiscountBps: bps } : {}),
    };
  });

/** Request body of `POST /orders`; the draft must pass `checkDraft`. */
export const toCreateBody = (
  draft: OrderDraft,
  options: { submit: boolean; withDiscount: boolean },
): OrderCreate => ({
  retailerId: draft.retailer?.id ?? '',
  ...(draft.warehouseId ? { warehouseId: draft.warehouseId } : {}),
  ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
  ...(draft.requestedDeliveryDate ? { requestedDeliveryDate: draft.requestedDeliveryDate } : {}),
  lines: toLineInputs(draft.lines, options.withDiscount),
  ...(options.submit ? { submit: true } : {}),
});

/**
 * The Idempotency-Key for sending `body`: the draft's own key for its first attempt and for every
 * retry of the same body; a changed body is a different request and gets a new key.
 */
export const keyFor = (draft: OrderDraft, body: OrderCreate): OrderDraft => {
  const json = JSON.stringify(body);
  if (draft.sentBody === null || draft.sentBody === json) return { ...draft, sentBody: json };
  return { ...draft, idempotencyKey: crypto.randomUUID(), sentBody: json };
};

/**
 * The draft after a create attempt ended. A definite answer from the server (success or refusal)
 * closes that attempt, so the next click is a new request with a new key: a stored refusal for the
 * old key could otherwise be replayed. When the outcome is uncertain (network failure, 5xx, 429,
 * "still running") the key and body stay as they are, so the retry cannot create a second order.
 */
export const settleDraft = (draft: OrderDraft, error: unknown): OrderDraft =>
  isUncertain(error) ? draft : { ...draft, idempotencyKey: crypto.randomUUID(), sentBody: null };

/** Base units per unit of a line (1 when the unit is unknown). */
export const unitFactor = (line: DraftLine): number =>
  line.units.find((unit) => unit.id === line.unitId)?.factorToBase ?? 1;

export interface ReducedDraft {
  draft: OrderDraft;
  dropped: number;
  changed: boolean;
}

/** "Reduce to available" on the local draft: cut quantities to the stock the server reported. */
export const reduceDraft = (draft: OrderDraft, shorts: readonly ShortLine[]): ReducedDraft => {
  const quantities = reduceToAvailable(
    draft.lines.map((line) => ({
      productId: line.productId,
      quantity: parseQuantity(line.quantity) ?? 0,
      factor: unitFactor(line),
    })),
    shorts,
  );
  const lines: DraftLine[] = [];
  let changed = false;
  draft.lines.forEach((line, index) => {
    const quantity = quantities[index] ?? 0;
    if (quantity !== parseQuantity(line.quantity)) changed = true;
    if (quantity >= 1) lines.push({ ...line, quantity: String(quantity) });
  });
  return {
    draft: { ...draft, lines, updatedAt: Date.now() },
    dropped: draft.lines.length - lines.length,
    changed,
  };
};

/** The draft's lines as the short-lines list needs them. */
export const namedLinesOfDraft = (draft: OrderDraft): NamedLine[] =>
  draft.lines.map((line) => ({
    productId: line.productId,
    quantity: parseQuantity(line.quantity) ?? 0,
    factor: unitFactor(line),
    name: line.name,
    unitName: line.units.find((unit) => unit.id === line.unitId)?.unitName ?? '',
  }));

/** A new draft line for a product: its active units, the base unit chosen first. */
export const lineForProduct = (product: Product): DraftLine | null => {
  const units = (product.units ?? []).filter((unit) => unit.status === 'ACTIVE');
  const unit = units.find((entry) => entry.isBase) ?? units[0];
  if (!unit) return null;
  return {
    uid: crypto.randomUUID(),
    productId: product.id,
    sku: product.sku,
    name: product.name,
    unitId: unit.id,
    units: units.map((entry) => ({
      id: entry.id,
      unitName: entry.unitName,
      factorToBase: entry.factorToBase,
    })),
    quantity: '1',
    discountPct: '',
  };
};
