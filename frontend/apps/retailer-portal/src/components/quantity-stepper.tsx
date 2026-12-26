import { Button, Input } from '@distributor/ui';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { normalizeDigits } from '@distributor/ui';

export const MAX_QUANTITY = 9999;

/**
 * `−  [ 3 ]  +` with 44 px targets. The number can also be typed (Bengali digits accepted) and is
 * committed when the field loses focus or Enter is pressed. A value of 0 means "remove".
 */
export function QuantityStepper({
  value,
  onChange,
  label,
  min = 0,
  max = MAX_QUANTITY,
  disabled = false,
}: {
  value: number;
  onChange: (next: number) => void;
  /** Product name, so screen readers say which item the buttons change. */
  label: string;
  min?: number;
  max?: number;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  // While typing the field keeps its own text; otherwise it follows the value.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? String(value);

  const commit = () => {
    const digits = normalizeDigits(text.trim());
    setDraft(null);
    const parsed = /^\d+$/.test(digits) ? Math.min(Number(digits), max) : value;
    const next = Math.max(parsed, min);
    if (next !== value) onChange(next);
  };

  return (
    <div role="group" aria-label={label} className="flex items-center gap-1">
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-11"
        disabled={disabled || value <= min}
        aria-label={t('portal.stepper.decrease', { name: label })}
        onClick={() => onChange(Math.max(min, value - 1))}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Input
        inputMode="numeric"
        dir="ltr"
        className="h-11 w-16 px-1 text-center text-base"
        aria-label={t('portal.stepper.quantity', { name: label })}
        value={text}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-11"
        disabled={disabled || value >= max}
        aria-label={t('portal.stepper.increase', { name: label })}
        onClick={() => onChange(Math.min(max, value + 1))}
      >
        <Plus aria-hidden="true" />
      </Button>
    </div>
  );
}
