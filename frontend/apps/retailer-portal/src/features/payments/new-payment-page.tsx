import {
  invalidateApiPath,
  useGetPortalMe,
  useSubmitPortalPayment,
  type PortalPaymentSubmit,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  currencyExponent,
  DecimalInput,
  decimalToMinor,
  Field,
  focusFirstInvalid,
  Input,
  NativeSelect,
  normalizeDigits,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { isIsoDate, todayIn } from '../../lib/dates';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { notifySuccess } from '../../lib/notify';
import { useOnline } from '../../lib/use-online';
import { usePortalErrors } from '../../lib/use-portal-errors';

/** Cash and cheques handed to a driver or sales rep are recorded by them, not here (UX RP-ACC-02). */
const METHODS = ['BANK_TRANSFER', 'MOBILE_WALLET'] as const;
type Method = (typeof METHODS)[number];
type Errors = Partial<Record<'amount' | 'reference' | 'paidOn', string>>;

/** RP-ACC-02: "I paid": amount, method, reference and date. Nothing posts until it is verified. */
export function NewPaymentPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const { message, fieldErrors } = usePortalErrors();
  const me = useGetPortalMe({ query: { select: (response) => response.data } });
  const submit = useSubmitPortalPayment();
  const idempotency = useFormIdempotencyKey();
  const currency = me.data?.distributor.currency;
  const today = todayIn(me.data?.distributor.timeZone);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<Method>('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [problem, setProblem] = useState<string | null>(null);

  const date = paidOn || today;
  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setProblem(null);
    const found: Errors = {};
    const minor = decimalToMinor(
      normalizeDigits(amount.trim()),
      currency ? currencyExponent(currency) : 2,
    );
    if (minor === null || minor <= 0) found.amount = t('portal.payments.issue.amount');
    if (!reference.trim()) found.reference = t('portal.payments.issue.reference');
    if (!isIsoDate(date) || date > today) found.paidOn = t('portal.payments.issue.date');
    setErrors(found);
    if (found.amount || found.reference || found.paidOn)
      focusFirstInvalid(event.currentTarget as HTMLElement);
    if (minor === null || found.amount || found.reference || found.paidOn || !currency) return;

    const data: PortalPaymentSubmit = {
      amount: { amountMinor: minor, currency },
      method,
      reference: reference.trim(),
      paidOn: date,
    };
    try {
      await submit.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/portal/payments');
      notifySuccess(t('portal.payments.sent'));
      await navigate('/payments', { replace: true });
    } catch (error) {
      idempotency.settle(error);
      const mapped = fieldErrors(error);
      if (Object.keys(mapped).length > 0) {
        setErrors({
          ...(mapped.amount ? { amount: mapped.amount } : {}),
          ...(mapped['amount.amountMinor'] ? { amount: mapped['amount.amountMinor'] } : {}),
          ...(mapped.reference ? { reference: mapped.reference } : {}),
          ...(mapped.paidOn ? { paidOn: mapped.paidOn } : {}),
        });
      } else {
        setProblem(message(error));
      }
    }
  };

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.payments.newTitle')}</h1>
      <p className="text-sm text-muted-foreground">{t('portal.payments.newIntro')}</p>
      <form noValidate onSubmit={(event) => void onSubmit(event)} className="grid gap-4">
        <Field label={t('portal.payments.amount')} error={errors.amount}>
          {(control) => (
            <DecimalInput
              {...control}
              className="h-12 text-lg"
              {...(currency ? { suffix: currency } : {})}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('portal.payments.methodLabel')}>
          {(control) => (
            <NativeSelect
              {...control}
              className="h-12"
              value={method}
              onChange={(event) =>
                setMethod(METHODS.find((value) => value === event.target.value) ?? 'BANK_TRANSFER')
              }
            >
              {METHODS.map((value) => (
                <option key={value} value={value}>
                  {t(`portal.payments.method.${value}`)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field
          label={t('portal.payments.reference')}
          hint={t('portal.payments.referenceHint')}
          error={errors.reference}
        >
          {(control) => (
            <Input
              {...control}
              dir="ltr"
              maxLength={120}
              autoComplete="off"
              className="h-12"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('portal.payments.paidOn')} error={errors.paidOn}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              className="h-12"
              max={today || undefined}
              value={date}
              onChange={(event) => setPaidOn(event.target.value)}
            />
          )}
        </Field>
        <Alert variant="info">{t('portal.payments.afterVerify')}</Alert>
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        {!online ? <Alert variant="warning">{t('portal.offline.sendDisabled')}</Alert> : null}
        <Button
          type="submit"
          size="touch"
          loading={submit.isPending}
          disabled={!online || !currency}
        >
          {t('portal.payments.send')}
        </Button>
      </form>
    </div>
  );
}
