import { useRequestPasswordReset } from '@distributor/api-client';
import { Alert, Button, Field, Input, useFieldErrorText, useProblemHandler } from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { forgotSchema, type ForgotValues } from './schemas';

/** DW-AUTH-02: always the same confirmation (no account enumeration). */
export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const request = useRequestPasswordReset();
  const form = useForm<ForgotValues>({
    resolver: zodResolver(forgotSchema),
    defaultValues: { email: '' },
  });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    try {
      await request.mutateAsync({ data: values });
      setSent(true);
    } catch (error) {
      handleProblem(error, { setError: form.setError, fields: ['email'] });
    }
  });

  return (
    <div className="grid gap-4">
      <div className="grid gap-1">
        <h1 className="text-xl font-semibold">{t('auth.forgot.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('auth.forgot.description')}</p>
      </div>
      {sent ? (
        <Alert variant="success">{t('auth.forgot.sent')}</Alert>
      ) : (
        <form noValidate onSubmit={submit} className="grid gap-4">
          {errors.root?.server?.message ? (
            <Alert variant="destructive">{errors.root.server.message}</Alert>
          ) : null}
          <Field label={t('auth.email')} error={fieldError(errors.email)}>
            {(control) => (
              <Input
                {...control}
                {...form.register('email')}
                type="email"
                autoComplete="email"
                dir="ltr"
              />
            )}
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
            {t('auth.forgot.submit')}
          </Button>
        </form>
      )}
      <p className="text-sm text-muted-foreground">{t('auth.forgot.phoneUsers')}</p>
      <Link to="/login" className="text-sm text-primary underline-offset-4 hover:underline">
        {t('auth.forgot.backToLogin')}
      </Link>
    </div>
  );
}
