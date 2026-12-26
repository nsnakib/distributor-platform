import {
  CheckboxField,
  DecimalInput,
  Field,
  Input,
  NativeSelect,
  useFieldErrorText,
  type DecimalInputProps,
} from '@distributor/ui';
import type { ComponentProps, ReactNode } from 'react';
import { Controller, get, type FieldValues, type Path, type UseFormReturn } from 'react-hook-form';

interface BaseProps<V extends FieldValues> {
  form: UseFormReturn<V>;
  name: Path<V>;
  label: ReactNode;
  hint?: ReactNode;
  className?: string;
}

type ErrorLike = { type?: unknown; message?: string | undefined } | undefined;

const useError = <V extends FieldValues>(form: UseFormReturn<V>, name: Path<V>) => {
  const fieldError = useFieldErrorText();
  const error: unknown = get(form.formState.errors, name);
  return fieldError(error as ErrorLike);
};

/** Text input registered with react-hook-form, with label, hint and (server or client) error. */
export function TextField<V extends FieldValues>({
  form,
  name,
  label,
  hint,
  className,
  ...input
}: BaseProps<V> & Omit<ComponentProps<'input'>, 'name' | 'form' | 'className'>) {
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} {...(className ? { className } : {})}>
      {(control) => <Input {...control} {...input} {...form.register(name)} />}
    </Field>
  );
}

export function SelectField<V extends FieldValues>({
  form,
  name,
  label,
  hint,
  className,
  options,
  placeholder,
  disabled,
}: BaseProps<V> & {
  options: readonly { value: string; label: string }[];
  /** Label of the empty option (omit to require a choice without an empty option). */
  placeholder?: string;
  disabled?: boolean;
}) {
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} {...(className ? { className } : {})}>
      {(control) => (
        <NativeSelect {...control} {...form.register(name)} disabled={disabled === true}>
          {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </NativeSelect>
      )}
    </Field>
  );
}

export function DecimalField<V extends FieldValues>({
  form,
  name,
  label,
  hint,
  className,
  ...input
}: BaseProps<V> & Omit<DecimalInputProps, 'name' | 'form' | 'className'>) {
  const error = useError(form, name);
  return (
    <Field label={label} hint={hint} error={error} {...(className ? { className } : {})}>
      {(control) => <DecimalInput {...control} {...input} {...form.register(name)} />}
    </Field>
  );
}

/** A labelled checkbox bound to a boolean form value. */
export function CheckboxRow<V extends FieldValues>({
  form,
  name,
  label,
  hint,
  disabled,
  className,
}: {
  form: UseFormReturn<V>;
  name: Path<V>;
  label: string;
  hint?: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Controller
      control={form.control}
      name={name}
      render={({ field }) => (
        <CheckboxField
          label={label}
          {...(hint ? { hint } : {})}
          checked={field.value === true}
          onCheckedChange={field.onChange}
          disabled={disabled === true}
          className={className ?? 'md:col-span-2'}
        />
      )}
    />
  );
}
