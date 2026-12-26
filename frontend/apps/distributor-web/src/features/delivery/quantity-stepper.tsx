import { Button, Input } from '@distributor/ui';
import { Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface QuantityStepperProps {
  /** Names the field for screen readers, e.g. "Delivered, Cola 250 ml". */
  label: string;
  value: string;
  onChange: (value: string) => void;
  onStep: (delta: 1 | -1) => void;
  invalid?: boolean;
  disabled?: boolean;
}

/** Large minus and plus buttons around a numeric field: one hand, in a moving vehicle. */
export function QuantityStepper({
  label,
  value,
  onChange,
  onStep,
  invalid,
  disabled,
}: QuantityStepperProps) {
  const { t } = useTranslation();
  return (
    <div className="flex items-center gap-2">
      <Button
        type="button"
        variant="outline"
        size="touch"
        className="size-12 px-0"
        aria-label={t('delivery.stepper.decrease', { label })}
        disabled={disabled}
        onClick={() => onStep(-1)}
      >
        <Minus aria-hidden="true" className="size-5" />
      </Button>
      <Input
        dir="ltr"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        className="h-12 w-20 text-center text-xl"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onFocus={(event) => event.target.select()}
      />
      <Button
        type="button"
        variant="outline"
        size="touch"
        className="size-12 px-0"
        aria-label={t('delivery.stepper.increase', { label })}
        disabled={disabled}
        onClick={() => onStep(1)}
      >
        <Plus aria-hidden="true" className="size-5" />
      </Button>
    </div>
  );
}
