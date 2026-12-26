import type { ReturnCondition } from '@distributor/api-client';
import { Field, Input, NativeSelect } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { parseWholeNumber } from '../stock/quantity';
import { ActionDialog } from './action-dialog';
import type { ReturnPayload } from './offline/types';
import { QuantityStepper } from './quantity-stepper';

export interface ReturnOption {
  orderLineId: string;
  name: string;
  unit: string;
  /** What can still come back: delivered minus returned (recorded or waiting). */
  max: number;
}

export interface ReturnDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  options: readonly ReturnOption[];
  submitting?: boolean;
  onSubmit: (payload: ReturnPayload) => void;
}

const CONDITIONS: readonly ReturnCondition[] = ['GOOD', 'DAMAGED'] as const;

/** "Retailer returns goods": one line, a quantity, GOOD or DAMAGED and why. */
export function ReturnDialog({
  open,
  onOpenChange,
  options,
  submitting,
  onSubmit,
}: ReturnDialogProps) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const [lineId, setLineId] = useState(options[0]?.orderLineId ?? '');
  const [quantity, setQuantity] = useState('1');
  const [condition, setCondition] = useState<ReturnCondition>('GOOD');
  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);

  const option = options.find((candidate) => candidate.orderLineId === lineId) ?? options[0];
  const parsed = parseWholeNumber(quantity);
  const issue =
    option === undefined
      ? 'none'
      : parsed === null || parsed < 1
        ? 'invalid'
        : parsed > option.max
          ? 'exceeds'
          : null;

  const submit = () => {
    if (!option || issue !== null || parsed === null) {
      setTouched(true);
      return;
    }
    const text = reason.trim();
    onSubmit({
      ...(text !== '' ? { reason: text } : {}),
      lines: [
        {
          orderLineId: option.orderLineId,
          quantityBase: parsed,
          condition,
          ...(text !== '' ? { reason: text } : {}),
        },
      ],
    });
  };

  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('delivery.return.title')}
      description={t('delivery.return.description')}
      submitLabel={t('delivery.return.submit')}
      submitting={submitting ?? false}
      onSubmit={submit}
    >
      <Field label={t('delivery.return.line')}>
        {(control) => (
          <NativeSelect
            {...control}
            className="h-12"
            value={option?.orderLineId ?? ''}
            onChange={(event) => {
              setLineId(event.target.value);
              setQuantity('1');
            }}
          >
            {options.map((candidate) => (
              <option key={candidate.orderLineId} value={candidate.orderLineId}>
                {candidate.name} ({formatters.number(candidate.max)} {candidate.unit})
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <div className="grid gap-2">
        <span className="text-sm font-medium">{t('delivery.return.quantity')}</span>
        <QuantityStepper
          label={t('delivery.return.quantityLabel')}
          value={quantity}
          invalid={touched && issue !== null}
          onChange={setQuantity}
          onStep={(delta) =>
            setQuantity(String(Math.min(option?.max ?? 1, Math.max(1, (parsed ?? 0) + delta))))
          }
        />
        {touched && issue === 'exceeds' && option ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t('delivery.return.exceeds', { max: formatters.number(option.max) })}
          </p>
        ) : null}
        {touched && issue === 'invalid' ? (
          <p role="alert" className="text-sm font-medium text-destructive">
            {t('delivery.return.invalid')}
          </p>
        ) : null}
      </div>
      <Field label={t('delivery.return.condition')}>
        {(control) => (
          <NativeSelect
            {...control}
            className="h-12"
            value={condition}
            onChange={(event) =>
              setCondition(CONDITIONS.find((c) => c === event.target.value) ?? 'GOOD')
            }
          >
            {CONDITIONS.map((value) => (
              <option key={value} value={value}>
                {t(`delivery.return.conditions.${value}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label={t('delivery.return.reason')}>
        {(control) => (
          <Input
            {...control}
            maxLength={200}
            className="h-12"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
        )}
      </Field>
    </ActionDialog>
  );
}
