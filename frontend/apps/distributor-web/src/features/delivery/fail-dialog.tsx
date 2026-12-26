import type { DeliveryFailureReason } from '@distributor/api-client';
import { Field, NativeSelect } from '@distributor/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionDialog } from './action-dialog';
import { TextArea } from '../orders/text-area';
import { FAILURE_REASONS } from './fail-reasons';
import type { FailPayload } from './offline/types';

export interface FailDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  submitting?: boolean;
  onSubmit: (payload: FailPayload) => void;
}

/** "Could not deliver": a reason from the six the API knows and an optional note. */
export function FailDialog({ open, onOpenChange, submitting, onSubmit }: FailDialogProps) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<DeliveryFailureReason | ''>('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const submit = () => {
    if (reason === '') {
      setTouched(true);
      return;
    }
    const text = note.trim();
    onSubmit({ reason, ...(text !== '' ? { note: text } : {}) });
  };
  return (
    <ActionDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('delivery.fail.title')}
      description={t('delivery.fail.description')}
      submitLabel={t('delivery.fail.submit')}
      submitting={submitting ?? false}
      destructive
      onSubmit={submit}
    >
      <Field
        label={t('delivery.fail.reason')}
        error={touched && reason === '' ? t('delivery.fail.reasonRequired') : undefined}
      >
        {(control) => (
          <NativeSelect
            {...control}
            className="h-12"
            value={reason}
            onChange={(event) =>
              setReason(FAILURE_REASONS.find((r) => r === event.target.value) ?? '')
            }
          >
            <option value="">{t('delivery.fail.choose')}</option>
            {FAILURE_REASONS.map((value) => (
              <option key={value} value={value}>
                {t(`delivery.fail.reasons.${value}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field label={t('delivery.fail.note')}>
        {(control) => (
          <TextArea
            {...control}
            maxLength={500}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </ActionDialog>
  );
}
