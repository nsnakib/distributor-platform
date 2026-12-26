import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Alert } from '../components/alert';
import { Button } from '../components/button';
import { Field } from '../components/field';
import { Input } from '../components/input';
import { useProblemHandler } from '../errors/use-problem-handler';
import { E164_PATTERN, normalizePhone } from '../lib/digits';

interface PhoneValues {
  phone: string;
}

/**
 * Validation uses react-hook-form rules rather than Zod: the two OTP forms are on the retailer
 * portal's first screen, where every kilobyte counts (170 KB budget, D17).
 */
const phoneRules = {
  validate: (value: string) =>
    !value.trim()
      ? 'validation.required'
      : E164_PATTERN.test(normalizePhone(value)) || 'validation.phone',
};

export interface PhoneRequestFormProps {
  defaultPhone?: string;
  /** Called with the normalised E.164 number; throw an ApiError to show it on the form. */
  onRequest: (phone: string) => Promise<void>;
}

/** Step 1 of phone + OTP sign-in (staff D46 and retailer D2). */
export function PhoneRequestForm({ defaultPhone = '', onRequest }: PhoneRequestFormProps) {
  const { t } = useTranslation();
  const handleProblem = useProblemHandler();
  const form = useForm<PhoneValues>({ defaultValues: { phone: defaultPhone } });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async ({ phone }) => {
    try {
      await onRequest(normalizePhone(phone));
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['phone'] });
    }
  });

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field
        label={t('otp.phoneLabel')}
        hint={t('otp.phoneHint')}
        error={errors.phone?.message ? t(errors.phone.message) : undefined}
      >
        {(control) => (
          <Input
            {...control}
            {...form.register('phone', phoneRules)}
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            className="h-11 text-start"
            placeholder="+8801711000000"
          />
        )}
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
        {t('otp.sendCode')}
      </Button>
    </form>
  );
}
