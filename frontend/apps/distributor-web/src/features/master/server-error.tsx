import { FormError } from '@distributor/ui';
import type { FieldValues, UseFormReturn } from 'react-hook-form';

/** Form-level server error (`root.server`), e.g. a business rule refusal. */
export function ServerError<V extends FieldValues>({ form }: { form: UseFormReturn<V> }) {
  const root = form.formState.errors.root as { server?: { message?: string } } | undefined;
  return <FormError message={root?.server?.message} />;
}
