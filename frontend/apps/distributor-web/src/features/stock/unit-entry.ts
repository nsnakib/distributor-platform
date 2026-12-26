import type { Product } from '@distributor/api-client';
import { selectableUnits, toBaseFromText } from './quantity';

/** The unit a product is counted in by default: its base unit (or the smallest active one). */
export const defaultUnitId = (product: Product | undefined): string =>
  selectableUnits(product?.units).find((unit) => unit.isBase)?.id ??
  selectableUnits(product?.units)[0]?.id ??
  '';

/** Base units of `text` counted in `unitId`, or `null` while either is missing or invalid. */
export const baseOfEntry = (
  product: Product | undefined,
  unitId: string,
  text: string,
): number | null => {
  const unit = product?.units?.find((candidate) => candidate.id === unitId);
  return unit ? toBaseFromText(text, unit.factorToBase) : null;
};
