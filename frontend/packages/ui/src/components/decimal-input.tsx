import type { ComponentProps } from 'react';
import { cn } from '../lib/cn';
import { Input } from './input';

export interface DecimalInputProps extends Omit<ComponentProps<'input'>, 'type' | 'inputMode'> {
  /** Unit shown inside the field at the end: a currency code or `%`. Read by screen readers. */
  suffix?: string;
}

/**
 * Text input for amounts and percentages. The value stays text (`"1250.50"`): convert it with
 * `decimalToMinor` / `percentToBps` so that no floating point is involved. Always left-to-right
 * because digits and the decimal point do not mirror.
 */
export function DecimalInput({ suffix, className, ...props }: DecimalInputProps) {
  return (
    <div className="relative">
      <Input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        dir="ltr"
        className={cn('text-end', suffix ? 'pe-14' : undefined, className)}
        {...props}
      />
      {suffix ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 end-3 flex items-center text-sm text-muted-foreground"
        >
          {suffix}
        </span>
      ) : null}
    </div>
  );
}
