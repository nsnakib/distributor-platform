import { useId, type ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Alert } from './alert';
import { Checkbox } from './checkbox';
import { Label } from './label';

/** A titled group of related fields inside a form (one column on phones, two from `md`). */
export function FormSection({
  title,
  description,
  children,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className={cn('grid gap-4', className)}>
      <div className="grid gap-1">
        <h3 id={headingId} className="text-base font-semibold">
          {title}
        </h3>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      <div className="grid gap-4 md:grid-cols-2">{children}</div>
    </section>
  );
}

/** Row of form buttons; primary action first in reading order. */
export function FormActions({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-wrap items-center gap-2 pt-2', className)}>{children}</div>;
}

/** Form-level server error (the `root.server` error of react-hook-form). */
export function FormError({ message }: { message: string | undefined }) {
  return message ? <Alert variant="destructive">{message}</Alert> : null;
}

export interface CheckboxFieldProps {
  label: ReactNode;
  hint?: ReactNode;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  className?: string;
}

/** One labelled checkbox with an optional hint (settings toggles, "is default"). */
export function CheckboxField({
  label,
  hint,
  checked,
  onCheckedChange,
  disabled,
  className,
}: CheckboxFieldProps) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className={cn('flex items-start gap-3', className)}>
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={hintId}
        onCheckedChange={(next) => onCheckedChange(next === true)}
        className="mt-0.5"
      />
      <div className="grid gap-1">
        <Label htmlFor={id} className="leading-5">
          {label}
        </Label>
        {hint ? (
          <p id={hintId} className="text-sm text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface CheckboxGroupOption {
  value: string;
  label: ReactNode;
  hint?: ReactNode;
  disabled?: boolean;
}

export interface CheckboxGroupProps {
  legend: ReactNode;
  options: readonly CheckboxGroupOption[];
  value: readonly string[];
  onChange: (value: string[]) => void;
  disabled?: boolean;
  error?: string | undefined;
  /** `inline` lays the options out as wrapping chips (weekdays); `list` stacks them. */
  layout?: 'list' | 'inline';
  className?: string;
}

/** Multi-select as a fieldset of checkboxes: keyboard and screen reader friendly. */
export function CheckboxGroup({
  legend,
  options,
  value,
  onChange,
  disabled,
  error,
  layout = 'list',
  className,
}: CheckboxGroupProps) {
  const id = useId();
  const selected = new Set(value);
  const toggle = (optionValue: string, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(optionValue);
    else next.delete(optionValue);
    onChange(options.map((option) => option.value).filter((candidate) => next.has(candidate)));
  };
  return (
    <fieldset
      className={cn('grid gap-2', className)}
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${id}-error` : undefined}
    >
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className={layout === 'inline' ? 'flex flex-wrap gap-x-4 gap-y-2' : 'grid gap-2'}>
        {options.map((option) => (
          <CheckboxField
            key={option.value}
            label={option.label}
            hint={option.hint}
            checked={selected.has(option.value)}
            disabled={disabled === true || option.disabled === true}
            onCheckedChange={(checked) => toggle(option.value, checked)}
          />
        ))}
      </div>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
