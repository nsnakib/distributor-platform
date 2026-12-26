import { Button, DecimalInput, Field, Input, NativeSelect, normalizeDigits } from '@distributor/ui';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { parseQuantity, type DraftLine, type LineProblem } from './order-draft';

/** One product line of the order form: unit, quantity (big touch targets) and, for staff, a discount. */
export function DraftLineCard({
  line,
  problem,
  withDiscount,
  disabled,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  problem: LineProblem | undefined;
  withDiscount: boolean;
  disabled: boolean;
  onChange: (patch: Partial<DraftLine>) => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const quantity = parseQuantity(line.quantity);
  const step = (delta: number) =>
    onChange({ quantity: String(Math.min(1_000_000, Math.max(1, (quantity ?? 0) + delta))) });
  return (
    <li className="grid gap-3 rounded-lg border p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{line.name}</p>
          <p dir="ltr" className="text-xs text-muted-foreground">
            {line.sku}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={t('orders.create.removeLine', { name: line.name })}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label={t('orders.create.unit')}>
          {(control) => (
            <NativeSelect
              {...control}
              value={line.unitId}
              disabled={disabled}
              onChange={(event) => onChange({ unitId: event.target.value })}
            >
              {line.units.map((unit) => (
                <option key={unit.id} value={unit.id}>
                  {unit.unitName}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field
          label={t('orders.create.quantity')}
          error={problem === 'quantity' ? t('orders.create.quantityInvalid') : undefined}
        >
          {(control) => (
            <div className="flex gap-1">
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={disabled || (quantity ?? 0) <= 1}
                aria-label={t('orders.create.decrease', { name: line.name })}
                onClick={() => step(-1)}
              >
                <Minus aria-hidden="true" />
              </Button>
              <Input
                {...control}
                inputMode="numeric"
                dir="ltr"
                className="text-center"
                value={line.quantity}
                disabled={disabled}
                onChange={(event) => onChange({ quantity: normalizeDigits(event.target.value) })}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                disabled={disabled}
                aria-label={t('orders.create.increase', { name: line.name })}
                onClick={() => step(1)}
              >
                <Plus aria-hidden="true" />
              </Button>
            </div>
          )}
        </Field>
      </div>
      {withDiscount ? (
        <Field
          label={t('orders.create.discount')}
          hint={t('orders.create.discountHint')}
          error={problem === 'discount' ? t('orders.create.discountInvalid') : undefined}
        >
          {(control) => (
            <DecimalInput
              {...control}
              suffix="%"
              value={line.discountPct}
              disabled={disabled}
              onChange={(event) => onChange({ discountPct: event.target.value })}
            />
          )}
        </Field>
      ) : null}
    </li>
  );
}
