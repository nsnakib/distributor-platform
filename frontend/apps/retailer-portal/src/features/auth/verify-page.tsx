import {
  ApiError,
  authSession,
  requestPortalOtp,
  verifyPortalOtp,
  type OtpChallenge,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  Field,
  Input,
  normalizeDigits,
  useCountdown,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { safeNextPath } from '../../lib/safe-redirect';
import { notifySuccess } from '../../lib/notify';
import { usePortalErrors } from '../../lib/use-portal-errors';

interface VerifyState {
  phone?: string;
  challenge?: OtpChallenge;
}

const CODE = /^\d{6}$/;

/**
 * RP-AUTH-02: one-time code. Shows the expiry countdown, the resend countdown (from the server's
 * `resendAvailableAt`), how many tries are left after a wrong code, and goes back to phone entry
 * when the challenge is locked.
 */
export function VerifyPage() {
  const location = useLocation();
  const { phone, challenge } = (location.state ?? {}) as VerifyState;
  if (!phone || !challenge) return <Navigate to={`/login${location.search}`} replace />;
  return <VerifyForm phone={phone} initial={challenge} />;
}

function VerifyForm({ phone, initial }: { phone: string; initial: OtpChallenge }) {
  const { t } = useTranslation();
  const { duration } = useFormatters();
  const { message } = usePortalErrors();
  const navigate = useNavigate();
  const location = useLocation();
  const input = useRef<HTMLInputElement>(null);
  const [challenge, setChallenge] = useState(initial);
  const [resendAt, setResendAt] = useState<number | string>(initial.resendAvailableAt);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [attemptsLeft, setAttemptsLeft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);
  const expiresIn = useCountdown(challenge.expiresAt);
  const resendIn = useCountdown(resendAt);

  useEffect(() => input.current?.focus(), []);

  const restart = (notice?: string) =>
    navigate(`/login${location.search}`, {
      replace: true,
      state: { phone, ...(notice ? { message: notice } : {}) },
    });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const digits = normalizeDigits(code.trim());
    setFormError(null);
    if (!CODE.test(digits)) {
      setCodeError(t('portal.login.codeHint'));
      input.current?.focus();
      return;
    }
    setCodeError(null);
    setBusy(true);
    try {
      const response = await verifyPortalOtp({ challengeId: challenge.challengeId, code: digits });
      authSession.setSession(response.data);
      const next = new URLSearchParams(location.search).get('next');
      await navigate(safeNextPath(next), { replace: true });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'OTP_TOO_MANY_ATTEMPTS') {
        await restart(message(error));
        return;
      }
      if (
        error instanceof ApiError &&
        (error.code === 'OTP_INVALID' || error.code === 'OTP_EXPIRED')
      ) {
        const left = error.problem?.data?.attemptsRemaining;
        if (error.code === 'OTP_INVALID' && typeof left === 'number') setAttemptsLeft(left);
        setCodeError(message(error));
        setCode('');
        input.current?.focus();
      } else {
        setFormError(message(error));
      }
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setResending(true);
    setFormError(null);
    try {
      const next = (await requestPortalOtp({ phone })).data;
      setChallenge(next);
      setResendAt(next.resendAvailableAt);
      setCode('');
      setCodeError(null);
      setAttemptsLeft(null);
      notifySuccess(t('otp.sentNeutral'));
      input.current?.focus();
    } catch (error) {
      if (error instanceof ApiError && error.code === 'OTP_RESEND_TOO_SOON') {
        setResendAt(Date.now() + (error.retryAfterSeconds ?? 60) * 1000);
      }
      setFormError(message(error));
    } finally {
      setResending(false);
    }
  };

  const expired = expiresIn <= 0;
  return (
    <Card>
      <CardContent className="grid gap-4 pt-6">
        <h1 className="text-xl font-semibold">{t('portal.login.verifyTitle')}</h1>
        <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
          <p dir="auto" className="text-sm text-muted-foreground">
            {t('otp.sentTo', { phone })}
          </p>
          {formError ? <Alert variant="destructive">{formError}</Alert> : null}
          <Field
            label={t('otp.codeLabel')}
            error={codeError ?? undefined}
            hint={expired ? t('otp.expired') : t('otp.expiresIn', { time: duration(expiresIn) })}
          >
            {(control) => (
              <Input
                {...control}
                ref={input}
                autoComplete="one-time-code"
                inputMode="numeric"
                maxLength={6}
                dir="ltr"
                className="h-14 text-center font-mono text-2xl tracking-[0.5em]"
                value={code}
                onChange={(event) => setCode(event.target.value)}
              />
            )}
          </Field>
          {attemptsLeft !== null ? (
            <p role="status" className="text-sm font-medium text-destructive">
              {t('portal.login.attemptsLeft', { n: attemptsLeft })}
            </p>
          ) : null}
          <Button type="submit" size="touch" className="w-full" loading={busy}>
            {t('otp.verify')}
          </Button>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="link"
              size="touch"
              className="px-0"
              onClick={() => void restart()}
            >
              {t('otp.changeNumber')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="touch"
              disabled={resendIn > 0}
              loading={resending}
              onClick={() => void resend()}
            >
              {resendIn > 0 ? t('otp.resendIn', { seconds: resendIn }) : t('otp.resend')}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
