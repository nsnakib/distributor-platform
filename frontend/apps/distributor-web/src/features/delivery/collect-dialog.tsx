import { DecimalInput, Field, Input, NativeSelect } from '@distributor/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTenantMoney } from '../../lib/tenant-money';
import { ActionDialog } from './action-dialog';
import type { CollectPayload } from './offline/types';

export interface CollectDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  retailerId: string;
  /** The currency of the delivery (falls back to the tenant's). */
  currency: string | undefined;
  submitting?: boolean;
  onSubmit: (payload: CollectPayload) => void;
}

type Method = CollectPayload['method'];

/** "Collect payment": cash or cheque, the amount in major units (sent as minor units). */
export function CollectDialog({
  open,
  onOpenChange,
  retailerId,
  currency,
  submitting,
  onSubmit,
}: CollectDialogProps) {
  const { t } = useTranslation();
  const money = useTenantMoney();
  const code = currency ?? money.currency;
  const [method, setMethod] = useState<Method>('CASH');
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [touched, setTouched] = useState(false);

  const minor = amount.trim() === '' ? null : money.fromText(amount);
  const amountIssue = minor === null ? 'invalid' : minor <= 0 ? 'positive' : null;
  const referenceIssue = method === 'CHEQUE' && reference.trim() === '';

  const submit = () => {
    if (amountIssue !== null || referenceIssue || minor === null || !code) {
      setTouched(true);
      return;
    }
    const cheque = reference.trim();
    onSubmit({
      retailerId,
      amount: { amountMinor: minor, currency: code },
      method,
      ...(method === 'CHEQUE' && cheque !== '' ? { reference: cheque } : {}),
    });
  };

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('delivery.collect.title')}
      description={t('delivery.collect.description')}
      submitLabel={t('delivery.collect.submit')}
      submitting={submitting ?? false}
      onSubmit={submit}
    >
      <Field label={t('delivery.collect.method')}>
        {(control) => (
          <NativeSelect
            {...control}
            className="h-12"
            value={method}
            onChange={(event) => setMethod(event.target.value === 'CHEQUE' ? 'CHEQUE' : 'CASH')}
          >
            <option value="CASH">{t('delivery.collect.methods.CASH')}</option>
            <option value="CHEQUE">{t('delivery.collect.methods.CHEQUE')}</option>
          </NativeSelect>
        )}
      </Field>
      <Field
        label={t('delivery.collect.amount')}
        error={
          touched && amountIssue
            ? amountIssue === 'positive'
              ? t('delivery.collect.amountPositive')
              : t('delivery.collect.amountInvalid')
            : undefined
        }
      >
        {(control) => (
          <DecimalInput
            {...control}
            className="h-12 text-lg"
            {...(code ? { suffix: code } : {})}
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        )}
      </Field>
      {method === 'CHEQUE' ? (
        <Field
          label={t('delivery.collect.cheque')}
          error={touched && referenceIssue ? t('delivery.collect.chequeRequired') : undefined}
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
      ) : null}
    </ActionDialog>
  );
}
