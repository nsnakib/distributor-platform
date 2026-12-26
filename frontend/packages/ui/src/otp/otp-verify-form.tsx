import type { OtpChallenge } from '@distributor/api-client';
import { ApiError } from '@distributor/api-client';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Alert } from '../components/alert';
import { Button } from '../components/button';
import { Field } from '../components/field';
import { Input } from '../components/input';
import { notifySuccess } from '../components/toaster';
import { useErrorMessage } from '../errors/messages';
import { useProblemHandler } from '../errors/use-problem-handler';
import { useCountdown } from '../hooks/use-countdown';
import { useFormatters } from '../i18n/format-context';
import { normalizeDigits } from '../lib/digits';

interface CodeValues {
  code: string;
}

const codeRules = {
  validate: (value: string) => /^\d{6}$/.test(normalizeDigits(value.trim())) || 'validation.otp',
};

export interface OtpVerifyFormProps {
  phone: string;
  challenge: OtpChallenge;
  onVerify: (challengeId: string, code: string) => Promise<void>;
  onResend: () => Promise<OtpChallenge>;
  /** Back to phone entry, e.g. after OTP_TOO_MANY_ATTEMPTS (with a message to show). */
  onRestart: (message?: string) => void;
}

/**
 * Step 2: single `one-time-code` input (paste and SMS autofill allowed, WCAG 3.3.8), expiry
 * countdown, resend after `resendAvailableAt`, attempts left from `OTP_INVALID`.
 */
export function OtpVerifyForm({
  phone,
  challenge: initialChallenge,
  onVerify,
  onResend,
  onRestart,
}: OtpVerifyFormProps) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const [challenge, setChallenge] = useState(initialChallenge);
  const [resendAt, setResendAt] = useState<number | string>(initialChallenge.resendAvailableAt);
  const [resending, setResending] = useState(false);
  const resendIn = useCountdown(resendAt);
  const expiresIn = useCountdown(challenge.expiresAt);

  const form = useForm<CodeValues>({ defaultValues: { code: '' } });
  const { errors, isSubmitting } = form.formState;
  const { setFocus } = form;

  // Move focus to the code field when this step opens (focus management, no autoFocus).
  useEffect(() => {
    setFocus('code');
  }, [setFocus]);

  const submit = form.handleSubmit(async ({ code }) => {
    try {
      await onVerify(challenge.challengeId, normalizeDigits(code.trim()));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'OTP_TOO_MANY_ATTEMPTS') {
        onRestart(describe(error));
        return;
      }
      if (
        error instanceof ApiError &&
        (error.code === 'OTP_INVALID' || error.code === 'OTP_EXPIRED')
      ) {
        form.setError(
          'code',
          { type: error.code, message: describe(error) },
          { shouldFocus: true },
        );
        return;
      }
      handleProblem(error, { setError: form.setError, fields: ['code'] });
    }
  });

  const resend = async () => {
    setResending(true);
    try {
      const next = await onResend();
      setChallenge(next);
      setResendAt(next.resendAvailableAt);
      form.reset({ code: '' });
      notifySuccess(t('otp.sentNeutral'));
    } catch (error) {
      if (error instanceof ApiError && error.code === 'OTP_RESEND_TOO_SOON') {
        setResendAt(Date.now() + (error.retryAfterSeconds ?? 60) * 1000);
      }
      handleProblem(error, { setError: form.setError, fallback: 'form' });
    } finally {
      setResending(false);
    }
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {t('otp.sentTo', { phone })}
        <span dir="ltr" className="sr-only">
          {phone}
        </span>
      </p>
      {errors.root?.server?.message ? (
        <Alert variant="destructive">{errors.root.server.message}</Alert>
      ) : null}
      <Field
        label={t('otp.codeLabel')}
        error={
          errors.code?.message
            ? errors.code.type === 'OTP_INVALID' || errors.code.type === 'OTP_EXPIRED'
              ? errors.code.message
              : t(errors.code.message)
            : undefined
        }
        hint={
          expiresIn > 0
            ? t('otp.expiresIn', { time: formatters.duration(expiresIn) })
            : t('otp.expired')
        }
      >
        {(control) => (
          <Input
            {...control}
            {...form.register('code', codeRules)}
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            dir="ltr"
            className="h-12 text-center font-mono text-2xl tracking-[0.5em]"
          />
        )}
      </Field>
      <Button type="submit" size="lg" className="w-full" loading={isSubmitting}>
        {t('otp.verify')}
      </Button>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="link"
          className="min-h-touch px-0"
          onClick={() => onRestart()}
        >
          {t('otp.changeNumber')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="min-h-touch"
          disabled={resendIn > 0}
          loading={resending}
          onClick={() => void resend()}
        >
          {resendIn > 0 ? t('otp.resendIn', { seconds: resendIn }) : t('otp.resend')}
        </Button>
      </div>
    </form>
  );
}
