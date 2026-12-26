import { ApiError, useConfirmPasswordReset } from '@distributor/api-client';
import {
  Alert,
  Button,
  Field,
  useErrorMessage,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { clearFragment, readFragmentParam } from '../../lib/fragment';
import { PasswordInput } from './password-input';
import { resetSchema, type ResetValues } from './schemas';

/** DW-AUTH-03 (`/reset-password#token=...`). */
export function ResetPasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [token] = useState(() => readFragmentParam('token'));
  const [fatal, setFatal] = useState<string | null>(null);
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const fieldError = useFieldErrorText();
  const confirm = useConfirmPasswordReset();
  const form = useForm<ResetValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => clearFragment(), []);

  const submit = form.handleSubmit(async ({ newPassword }) => {
    if (!token) return;
    try {
      await confirm.mutateAsync({ data: { token, newPassword } });
      await navigate('/login', { replace: true, state: { message: t('auth.reset.done') } });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'PASSWORD_RESET_TOKEN_INVALID') {
        setFatal(describe(error));
        return;
      }
      if (error instanceof ApiError && error.code === 'PASSWORD_POLICY_VIOLATION') {
        form.setError(
          'newPassword',
          { type: error.code, message: describe(error) },
          { shouldFocus: true },
        );
        return;
      }
      handleProblem(error, { setError: form.setError, fields: ['newPassword'] });
    }
  });

  if (!token || fatal) {
    return (
      <div className="grid gap-4">
        <h1 className="text-xl font-semibold">{t('auth.reset.title')}</h1>
        <Alert variant="destructive">{fatal ?? t('auth.reset.missingToken')}</Alert>
        <Button asChild variant="outline">
          <Link to="/forgot-password">{t('auth.reset.requestNew')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <h1 className="text-xl font-semibold">{t('auth.reset.title')}</h1>
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field
        label={t('auth.reset.newPassword')}
        hint={t('auth.reset.hint')}
        error={fieldError(errors.newPassword)}
      >
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('newPassword')}
            autoComplete="new-password"
          />
        )}
      </Field>
      <Field label={t('auth.reset.confirmPassword')} error={fieldError(errors.confirmPassword)}>
        {(control) => (
          <PasswordInput
            {...control}
            {...form.register('confirmPassword')}
            autoComplete="new-password"
          />
        )}
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
        {t('auth.reset.submit')}
      </Button>
    </form>
  );
}
