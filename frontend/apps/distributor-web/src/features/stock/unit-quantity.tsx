import type { Product } from '@distributor/api-client';
import { Field, Input, NativeSelect } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { selectableUnits } from './quantity';
import { baseOfEntry } from './unit-entry';

export interface UnitQuantityFieldsProps {
  /** `undefined` while the product (and so its units) loads. */
  product: Product | undefined;
  unitId: string;
  quantity: string;
  onUnitChange: (unitId: string) => void;
  onQuantityChange: (quantity: string) => void;
  unitLabel: string;
  quantityLabel: string;
  unitError?: string | undefined;
  quantityError?: string | undefined;
  disabled?: boolean;
}

/**
 * A quantity typed in one of the product's units (5 CASE), with what it is in base units shown
 * underneath (= 120 PCS). The API always receives base units for adjustments and counts, so the
 * person never has to do the multiplication.
 */
export function UnitQuantityFields({
  product,
  unitId,
  quantity,
  onUnitChange,
  onQuantityChange,
  unitLabel,
  quantityLabel,
  unitError,
  quantityError,
  disabled = false,
}: UnitQuantityFieldsProps) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const units = selectableUnits(product?.units);
  const chosen = units.find((unit) => unit.id === unitId);
  const base = baseOfEntry(product, unitId, quantity);
  const showBase = chosen !== undefined && chosen.factorToBase > 1 && base !== null;
  return (
    <>
      <Field label={quantityLabel} error={quantityError}>
        {(control) => (
          <Input
            {...control}
            dir="ltr"
            inputMode="numeric"
            autoComplete="off"
            value={quantity}
            disabled={disabled}
            onChange={(event) => onQuantityChange(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={unitLabel}
        error={unitError}
        hint={
          showBase
            ? t('stock.equivalent', {
                quantity: formatters.number(base),
                unit: product?.baseUnit ?? '',
              })
            : undefined
        }
      >
        {(control) => (
          <NativeSelect
            {...control}
            value={unitId}
            disabled={disabled || units.length === 0}
            onChange={(event) => onUnitChange(event.target.value)}
          >
            {units.length === 0 ? <option value="" /> : null}
            {units.map((unit) => (
              <option key={unit.id} value={unit.id}>
                {unit.factorToBase > 1
                  ? t('stock.unitOption', {
                      unit: unit.unitName,
                      factor: formatters.number(unit.factorToBase),
                      base: product?.baseUnit ?? '',
                    })
                  : unit.unitName}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
    </>
  );
}
