import { ApiError, requestPortalOtp } from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  E164_PATTERN,
  Field,
  Input,
  normalizePhone,
  useCountdown,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router';
import { usePortalErrors } from '../../lib/use-portal-errors';

interface LoginState {
  phone?: string;
  message?: string;
}

const WAIT_CODES = new Set(['OTP_RATE_LIMITED', 'OTP_RESEND_TOO_SOON', 'RATE_LIMITED']);

/**
 * RP-AUTH-01: phone number entry. The answer is always the same neutral message (D2). When the
 * server says to wait (rate limit), the button counts the seconds down from `Retry-After`.
 */
export function LoginPage() {
  const { t } = useTranslation();
  const { duration } = useFormatters();
  const { message } = usePortalErrors();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as LoginState;
  const [phone, setPhone] = useState(state.phone ?? '');
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [waitUntil, setWaitUntil] = useState<number | null>(null);
  const waiting = useCountdown(waitUntil);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const normalized = normalizePhone(phone);
    setFormError(null);
    if (!normalized) return setFieldError(t('validation.required'));
    if (!E164_PATTERN.test(normalized)) return setFieldError(t('validation.phone'));
    setFieldError(null);
    setBusy(true);
    try {
      const response = await requestPortalOtp({ phone: normalized });
      await navigate(`/login/verify${location.search}`, {
        state: { phone: normalized, challenge: response.data },
      });
    } catch (error) {
      if (error instanceof ApiError && (WAIT_CODES.has(error.code) || error.status === 429)) {
        setWaitUntil(Date.now() + (error.retryAfterSeconds ?? 60) * 1000);
      }
      setFormError(message(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardContent className="grid gap-4 pt-6">
        <div className="grid gap-1">
          <h1 className="text-xl font-semibold">{t('portal.login.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('portal.login.subtitle')}</p>
        </div>
        {state.message ? <Alert variant="warning">{state.message}</Alert> : null}
        <form noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
          {formError ? <Alert variant="destructive">{formError}</Alert> : null}
          <Field
            label={t('otp.phoneLabel')}
            hint={t('otp.phoneHint')}
            error={fieldError ?? undefined}
          >
            {(control) => (
              <Input
                {...control}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                dir="ltr"
                className="h-12 text-start text-lg"
                placeholder="+8801711000000"
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            size="touch"
            className="w-full"
            loading={busy}
            disabled={waiting > 0}
          >
            {waiting > 0
              ? t('portal.login.tryAgainIn', { time: duration(waiting) })
              : t('otp.sendCode')}
          </Button>
        </form>
        <p className="text-sm text-muted-foreground">{t('portal.login.notRegistered')}</p>
      </CardContent>
    </Card>
  );
}
