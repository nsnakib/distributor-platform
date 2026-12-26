import {
  invalidateApiPath,
  useApproveReceivableAdjustment,
  useRejectReceivableAdjustment,
  useRequestReceivableAdjustment,
  type ReceivableAdjustment,
} from '@distributor/api-client';
import {
  Alert,
  DecimalInput,
  Field,
  FormDialog,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionShell } from '../../lib/decision-shell';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useTenantMoney } from '../../lib/tenant-money';
import { hasCode } from '../fulfilment/fulfilment-errors';
import { TextArea } from '../orders/text-area';
import { RetailerName, RetailerSelect } from './retailer-select';

const MAX_REASON = 500;
const MIN_REASON = 3;

const REFRESH_PATHS = ['/api/v1/receivables', '/api/v1/dashboard'] as const;

type Direction = 'INCREASE' | 'DECREASE';

/**
 * Ask for a signed correction of one retailer's balance. People choose the effect (increase or
 * decrease what the retailer owes) and type a positive amount, so a sign can never be typed wrong;
 * the API receives the signed minor units. Someone else must approve it.
 */
export function RequestAdjustmentDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const formId = useId();
  const money = useTenantMoney();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const request = useRequestReceivableAdjustment();
  const idempotency = useFormIdempotencyKey();
  const [retailerId, setRetailerId] = useState('');
  const [direction, setDirection] = useState<Direction>('INCREASE');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const minor = amount.trim() === '' ? null : money.fromText(amount);
  const amountIssue = minor === null ? 'amount' : minor <= 0 ? 'amountPositive' : null;
  const reasonIssue = reason.trim().length < MIN_REASON;
  const preview =
    minor !== null && minor > 0 && money.currency
      ? t(`receivableAdjustments.request.preview.${direction}`, {
          amount: formatters.money(minor, money.currency),
        })
      : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (
      retailerId === '' ||
      amountIssue !== null ||
      reasonIssue ||
      minor === null ||
      !money.currency
    ) {
      setTouched(true);
      return;
    }
    setProblem(null);
    const data = {
      retailerId,
      amount: {
        amountMinor: direction === 'DECREASE' ? -minor : minor,
        currency: money.currency,
      },
      reason: reason.trim(),
    };
    try {
      await request.mutateAsync({
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/receivables/adjustments');
      notifySuccess(t('receivableAdjustments.request.done'));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
    }
  };

  return (
    <FormDialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t('receivableAdjustments.request.title')}
      description={t('receivableAdjustments.request.description')}
      formId={formId}
      submitLabel={t('receivableAdjustments.request.submit')}
      loading={request.isPending}
    >
      <form id={formId} noValidate onSubmit={(event) => void submit(event)} className="grid gap-4">
        <RetailerSelect
          label={t('receivableAdjustments.columns.retailer')}
          value={retailerId}
          onChange={setRetailerId}
          error={touched && retailerId === '' ? t('payments.issue.retailer') : undefined}
        />
        <Field
          label={t('receivableAdjustments.request.effect')}
          hint={t('receivableAdjustments.request.effectHint')}
        >
          {(control) => (
            <NativeSelect
              {...control}
              value={direction}
              onChange={(event) =>
                setDirection(event.target.value === 'DECREASE' ? 'DECREASE' : 'INCREASE')
              }
            >
              <option value="INCREASE">{t('receivableAdjustments.request.increase')}</option>
              <option value="DECREASE">{t('receivableAdjustments.request.decrease')}</option>
            </NativeSelect>
          )}
        </Field>
        <Field
          label={t('receivableAdjustments.request.amount')}
          error={touched && amountIssue ? t(`payments.issue.${amountIssue}`) : undefined}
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
        {preview ? <Alert variant="info">{preview}</Alert> : null}
        <Field
          label={t('receivableAdjustments.request.reason')}
          error={touched && reasonIssue ? t('validation.reasonMin') : undefined}
        >
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_REASON}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
      </form>
    </FormDialog>
  );
}

export type AdjustmentDecision = 'approve' | 'reject';

/**
 * Approve or reject one pending request. RECEIVABLE_ADJUSTMENT_SELF_APPROVAL (422) stays in the
 * dialog; RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION (409) means someone decided first, so the list
 * refreshes behind the dialog and only Close is offered.
 */
export function AdjustmentDecisionDialog({
  decision,
  adjustment,
  onClose,
}: {
  decision: AdjustmentDecision;
  adjustment: ReceivableAdjustment;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const approve = useApproveReceivableAdjustment();
  const reject = useRejectReceivableAdjustment();
  const idempotency = useFormIdempotencyKey();
  const [reason, setReason] = useState('');
  const [reasonIssue, setReasonIssue] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = approve.isPending || reject.isPending;

  const run = async () => {
    const trimmed = reason.trim();
    if (decision === 'reject' && trimmed.length < MIN_REASON) {
      setReasonIssue(true);
      return;
    }
    setProblem(null);
    const headers = { 'Idempotency-Key': idempotency.keyFor(`${decision}:${trimmed}`) };
    try {
      if (decision === 'approve') await approve.mutateAsync({ id: adjustment.id, headers });
      else await reject.mutateAsync({ id: adjustment.id, data: { reason: trimmed }, headers });
      idempotency.settle();
      await Promise.all(REFRESH_PATHS.map((path) => invalidateApiPath(queryClient, path)));
      notifySuccess(t(`receivableAdjustments.actions.${decision}Done`));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
      if (hasCode(error, 'RECEIVABLE_ADJUSTMENT_INVALID_TRANSITION')) {
        setStale(true);
        void invalidateApiPath(queryClient, '/api/v1/receivables/adjustments');
      }
    }
  };

  const signed = adjustment.amount.amountMinor;
  return (
    <DecisionShell
      title={t(`receivableAdjustments.actions.${decision}Title`)}
      description={t(`receivableAdjustments.actions.${decision}Body`)}
      problem={problem}
      stale={stale}
      busy={busy}
      submitLabel={t(`receivableAdjustments.actions.${decision}`)}
      destructive={decision === 'reject'}
      onSubmit={() => void run()}
      onClose={onClose}
    >
      <div className="grid gap-1 rounded-md border p-3 text-sm">
        <span className="font-medium">
          <RetailerName retailerId={adjustment.retailerId} link={false} />
        </span>
        <span dir="ltr" className="font-medium">
          {signed > 0 ? '+' : ''}
          {formatters.money(signed, adjustment.amount.currency)}
        </span>
        <span className="text-muted-foreground">{adjustment.reason}</span>
      </div>
      {decision === 'reject' ? (
        <Field
          label={t('receivableAdjustments.actions.rejectReason')}
          error={reasonIssue ? t('validation.reasonMin') : undefined}
        >
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_REASON}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setReasonIssue(false);
              }}
            />
          )}
        </Field>
      ) : null}
    </DecisionShell>
  );
}
