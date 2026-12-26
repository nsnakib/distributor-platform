import {
  invalidateApiPath,
  isApiError,
  useRejectPayment,
  useVerifyPayment,
  type Payment,
  type PaymentVerify,
} from '@distributor/api-client';
import { DecimalInput, Field, Input, notifySuccess, useErrorMessage } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionShell } from '../../lib/decision-shell';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useTenantMoney } from '../../lib/tenant-money';
import { hasCode } from '../fulfilment/fulfilment-errors';
import { TextArea } from '../orders/text-area';
import { PAYMENT_REFRESH_PATHS } from './payment-types';
import { RetailerName } from './retailer-select';

export type PaymentDecision = 'verify' | 'reject';

const MAX_TEXT = 500;
const MIN_REASON = 3;

/**
 * Verify (optionally with a corrected amount) or reject one payment waiting for verification.
 * A refusal stays in the dialog with its wording: PAYMENT_INVALID_TRANSITION means someone
 * decided first (the list refreshes and only Close is offered); a 403 on verify means the person
 * collected or submitted the money themselves.
 */
export function PaymentDecisionDialog({
  decision,
  payment,
  onClose,
}: {
  decision: PaymentDecision;
  payment: Payment;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const money = useTenantMoney();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const verify = useVerifyPayment();
  const reject = useRejectPayment();
  const idempotency = useFormIdempotencyKey();
  const [corrected, setCorrected] = useState('');
  const [text, setText] = useState('');
  const [issue, setIssue] = useState<'amount' | 'reason' | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = verify.isPending || reject.isPending;

  const run = async () => {
    const trimmed = text.trim();
    let data: PaymentVerify = {};
    if (decision === 'reject' && trimmed.length < MIN_REASON) {
      setIssue('reason');
      return;
    }
    if (decision === 'verify') {
      const minor = corrected.trim() === '' ? undefined : money.fromText(corrected);
      if (minor === null || (minor !== undefined && minor <= 0)) {
        setIssue('amount');
        return;
      }
      data = {
        ...(minor === undefined
          ? {}
          : { amount: { amountMinor: minor, currency: payment.amount.currency } }),
        ...(trimmed ? { note: trimmed } : {}),
      };
    }
    setProblem(null);
    const headers = {
      'Idempotency-Key': idempotency.keyFor(`${decision}:${JSON.stringify(data)}:${trimmed}`),
    };
    try {
      if (decision === 'verify') await verify.mutateAsync({ id: payment.id, data, headers });
      else await reject.mutateAsync({ id: payment.id, data: { reason: trimmed }, headers });
      idempotency.settle();
      await Promise.all(PAYMENT_REFRESH_PATHS.map((path) => invalidateApiPath(queryClient, path)));
      notifySuccess(t(`payments.actions.${decision}Done`, { no: payment.paymentNo }));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      if (
        decision === 'verify' &&
        isApiError(error) &&
        (error.code === 'PERMISSION_DENIED' || error.code === 'PAYMENT_SELF_VERIFICATION')
      ) {
        setProblem(t('payments.actions.ownCollection'));
      } else {
        setProblem(describe(error));
      }
      if (hasCode(error, 'PAYMENT_INVALID_TRANSITION')) {
        setStale(true);
        void invalidateApiPath(queryClient, '/api/v1/payments');
      }
    }
  };

  return (
    <DecisionShell
      title={t(`payments.actions.${decision}Title`, { no: payment.paymentNo })}
      description={t(`payments.actions.${decision}Body`)}
      problem={problem}
      stale={stale}
      busy={busy}
      submitLabel={t(`payments.actions.${decision}`)}
      destructive={decision === 'reject'}
      onSubmit={() => void run()}
      onClose={onClose}
    >
      <div className="grid gap-1 rounded-md border p-3 text-sm">
        <span>
          <RetailerName retailerId={payment.retailerId} link={false} />
        </span>
        <span dir="ltr" className="font-medium">
          {formatters.money(payment.amount.amountMinor, payment.amount.currency)}
        </span>
      </div>
      {decision === 'verify' ? (
        <>
          <Field
            label={t('payments.actions.correctedAmount')}
            hint={t('payments.actions.correctedHint')}
            error={issue === 'amount' ? t('payments.issue.amount') : undefined}
          >
            {(control) => (
              <DecimalInput
                {...control}
                suffix={payment.amount.currency}
                value={corrected}
                onChange={(event) => {
                  setCorrected(event.target.value);
                  setIssue(null);
                }}
              />
            )}
          </Field>
          <Field label={t('payments.actions.noteOptional')}>
            {(control) => (
              <Input
                {...control}
                maxLength={MAX_TEXT}
                value={text}
                onChange={(event) => setText(event.target.value)}
              />
            )}
          </Field>
        </>
      ) : (
        <Field
          label={t('payments.actions.rejectReason')}
          error={issue === 'reason' ? t('validation.reasonMin') : undefined}
        >
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_TEXT}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setIssue(null);
              }}
            />
          )}
        </Field>
      )}
    </DecisionShell>
  );
}
