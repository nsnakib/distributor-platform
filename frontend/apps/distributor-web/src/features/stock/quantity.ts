import { normalizeDigits } from '@distributor/ui';

/** A unit of a product: `factorToBase` base units make one of it (CASE = 24 PCS). */
export interface UnitFactor {
  unitName: string;
  factorToBase: number;
  status?: string;
}

export interface QuantityPart {
  unitName: string;
  count: number;
}

export interface Breakdown {
  negative: boolean;
  parts: QuantityPart[];
}

/**
 * Split a quantity in base units into whole units, largest first (130 PCS with CASE = 24 is
 * 5 CASE + 10 PCS). Exact integer math (BigInt), no division of floats. Returns `null` when the
 * product has no unit bigger than the base unit, so there is nothing more readable to show.
 * The remainder is always expressed in the smallest unit (the base unit, factor 1).
 */
export const breakdownBase = (
  quantityBase: number,
  units: readonly UnitFactor[],
): Breakdown | null => {
  if (!Number.isSafeInteger(quantityBase)) return null;
  const factors = new Map<number, string>();
  for (const unit of units) {
    if (unit.status !== undefined && unit.status !== 'ACTIVE') continue;
    if (!Number.isSafeInteger(unit.factorToBase) || unit.factorToBase < 1) continue;
    if (!factors.has(unit.factorToBase)) factors.set(unit.factorToBase, unit.unitName);
  }
  const ordered = [...factors.entries()].sort((a, b) => b[0] - a[0]);
  const hasLarger = ordered.some(([factor]) => factor > 1);
  const base = factors.get(1);
  if (!hasLarger || base === undefined) return null;

  const negative = quantityBase < 0;
  let rest = BigInt(Math.abs(quantityBase));
  const parts: QuantityPart[] = [];
  for (const [factor, unitName] of ordered) {
    const size = BigInt(factor);
    const count = rest / size;
    rest -= count * size;
    if (count > 0n) parts.push({ unitName, count: Number(count) });
  }
  if (parts.length === 0) parts.push({ unitName: base, count: 0 });
  return { negative, parts };
};

/** Convert a quantity entered in a unit to base units; `null` when it is not exact or too big. */
export const toBase = (quantity: number, factorToBase: number): number | null => {
  if (!Number.isSafeInteger(quantity) || !Number.isSafeInteger(factorToBase) || factorToBase < 1) {
    return null;
  }
  const result = BigInt(quantity) * BigInt(factorToBase);
  return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : null;
};

/** A whole number typed by a person: digits only (Bengali digits and separators accepted). */
export const parseWholeNumber = (text: string): number | null => {
  const value = normalizeDigits(text).replace(/[,\s]/g, '');
  if (!/^\d{1,15}$/.test(value)) return null;
  return Number(value);
};

/** Active units to choose from, the base unit first and then by growing factor. */
export const selectableUnits = <U extends UnitFactor>(units: readonly U[] | undefined): U[] =>
  (units ?? [])
    .filter((unit) => unit.status === undefined || unit.status === 'ACTIVE')
    .sort((a, b) => a.factorToBase - b.factorToBase);

/** Whole units counted by hand as `count` of the unit with `factorToBase`, in base units. */
export const toBaseFromText = (text: string, factorToBase: number): number | null => {
  const quantity = parseWholeNumber(text);
  return quantity === null ? null : toBase(quantity, factorToBase);
};
