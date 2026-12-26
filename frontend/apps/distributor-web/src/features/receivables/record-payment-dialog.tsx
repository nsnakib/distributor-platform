import {
  invalidateApiPath,
  useRecordPayment,
  type PaymentRecord,
  type PaymentRecordMethod,
} from '@distributor/api-client';
import {
  Alert,
  DecimalInput,
  Field,
  FormDialog,
  Input,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../auth/use-me';
import { isIsoDate, todayIn } from '../../lib/dates';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useTenantMoney } from '../../lib/tenant-money';
import { TextArea } from '../orders/text-area';
import { PAYMENT_METHODS, PAYMENT_REFRESH_PATHS } from './payment-types';
import { RetailerSelect } from './retailer-select';

const MAX_TEXT = 500;

type Issue = 'retailer' | 'amount' | 'amountPositive' | 'paidOn';

/**
 * The accountant records a payment: it is verified at once and posts to the ledger. The key is
 * required by the API and is kept while the outcome is unknown, so a retry can never post twice.
 */
export function RecordPaymentDialog({
  open,
  onOpenChange,
  retailerId: initialRetailerId = '',
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  retailerId?: string;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const me = useMe();
  const money = useTenantMoney();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const record = useRecordPayment();
  const idempotency = useFormIdempotencyKey();
  const [retailerId, setRetailerId] = useState(initialRetailerId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<PaymentRecordMethod>('CASH');
  const [reference, setReference] = useState('');
  const [paidOn, setPaidOn] = useState(() => todayIn(me.data?.tenant.timeZone));
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const minor = amount.trim() === '' ? null : money.fromText(amount);
  const issues: Issue[] = [];
  if (retailerId === '') issues.push('retailer');
  if (minor === null) issues.push('amount');
  else if (minor <= 0) issues.push('amountPositive');
  if (!isIsoDate(paidOn)) issues.push('paidOn');
  const issue = (name: Issue) =>
    touched && issues.includes(name) ? t(`payments.issue.${name}`) : undefined;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (issues.length > 0 || minor === null || !money.currency) {
      setTouched(true);
      return;
    }
    setProblem(null);
    const data: PaymentRecord = {
      retailerId,
      amount: { amountMinor: minor, currency: money.currency },
      method,
      paidOn,
      ...(reference.trim() ? { reference: reference.trim() } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    };
    try {
      const response = await record.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await Promise.all(PAYMENT_REFRESH_PATHS.map((path) => invalidateApiPath(queryClient, path)));
      notifySuccess(
        t('payments.recorded', {
          no: response.data.paymentNo,
          balance: formatters.money(
            response.data.balanceAfter.amountMinor,
            response.data.balanceAfter.currency,
          ),
        }),
      );
      onOpenChange(false);
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
    }
  };

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('payments.record.title')}
      description={t('payments.record.description')}
      formId={formId}
      submitLabel={t('payments.record.submit')}
      loading={record.isPending}
    >
      <form id={formId} noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
        <RetailerSelect
          label={t('payments.record.retailer')}
          value={retailerId}
          onChange={setRetailerId}
          error={issue('retailer')}
        />
        <Field
          label={t('payments.record.amount')}
          error={issue('amount') ?? issue('amountPositive')}
        >
          {(control) => (
            <DecimalInput
              {...control}
              {...(money.currency ? { suffix: money.currency } : {})}
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('payments.record.method')}>
          {(control) => (
            <NativeSelect
              {...control}
              value={method}
              onChange={(event) =>
                setMethod(PAYMENT_METHODS.find((value) => value === event.target.value) ?? 'CASH')
              }
            >
              {PAYMENT_METHODS.map((value) => (
                <option key={value} value={value}>
                  {t(`payments.method.${value}`)}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
        <Field label={t('payments.record.reference')} hint={t('payments.record.referenceHint')}>
          {(control) => (
            <Input
              {...control}
              dir="ltr"
              maxLength={120}
              autoComplete="off"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('payments.record.paidOn')} error={issue('paidOn')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={paidOn}
              onChange={(event) => setPaidOn(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('payments.record.note')}>
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_TEXT}
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          )}
        </Field>
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      </form>
    </FormDialog>
  );
}
