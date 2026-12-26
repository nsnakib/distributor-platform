import {
  invalidateApiPath,
  useResolveDiscrepancy,
  type Discrepancy,
  type DiscrepancyResolution,
} from '@distributor/api-client';
import { Field, NativeSelect, notifySuccess, useErrorMessage } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DecisionShell } from '../../lib/decision-shell';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { hasCode } from '../fulfilment/fulfilment-errors';
import { TextArea } from '../orders/text-area';
import { DISCREPANCY_RESOLUTIONS } from './discrepancy-types';

const MAX_NOTE = 500;
const MIN_NOTE = 3;

/**
 * Close one open discrepancy with a resolution and a note. DISCREPANCY_ALREADY_RESOLVED (409)
 * means someone was first: the list refreshes behind the dialog and only Close is offered.
 * Stock corrections are made with a stock adjustment, not here.
 */
export function ResolveDiscrepancyDialog({
  discrepancy,
  onClose,
}: {
  discrepancy: Discrepancy;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const resolve = useResolveDiscrepancy();
  const idempotency = useFormIdempotencyKey();
  const [resolution, setResolution] = useState<DiscrepancyResolution | ''>('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const noteIssue = note.trim().length < MIN_NOTE;

  const run = async () => {
    if (resolution === '' || noteIssue) {
      setTouched(true);
      return;
    }
    setProblem(null);
    const data = { resolution, note: note.trim() };
    try {
      await resolve.mutateAsync({
        id: discrepancy.id,
        data,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(data)) },
      });
      idempotency.settle();
      await Promise.all(
        ['/api/v1/discrepancies', '/api/v1/dashboard'].map((path) =>
          invalidateApiPath(queryClient, path),
        ),
      );
      notifySuccess(t('control.discrepancies.resolved'));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
      if (hasCode(error, 'DISCREPANCY_ALREADY_RESOLVED')) {
        setStale(true);
        void invalidateApiPath(queryClient, '/api/v1/discrepancies');
      }
    }
  };

  return (
    <DecisionShell
      title={t('control.discrepancies.resolveTitle')}
      description={t('control.discrepancies.resolveBody')}
      problem={problem}
      stale={stale}
      busy={resolve.isPending}
      submitLabel={t('control.discrepancies.resolve')}
      onSubmit={() => void run()}
      onClose={onClose}
    >
      <p className="rounded-md border p-3 text-sm">{discrepancy.reason}</p>
      <Field
        label={t('control.discrepancies.resolution')}
        error={touched && resolution === '' ? t('validation.required') : undefined}
      >
        {(control) => (
          <NativeSelect
            {...control}
            value={resolution}
            onChange={(event) =>
              setResolution(
                DISCREPANCY_RESOLUTIONS.find((value) => value === event.target.value) ?? '',
              )
            }
          >
            <option value="">{t('control.discrepancies.chooseResolution')}</option>
            {DISCREPANCY_RESOLUTIONS.map((value) => (
              <option key={value} value={value}>
                {t(`control.discrepancies.resolutions.${value}`)}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
      <Field
        label={t('control.discrepancies.note')}
        error={touched && noteIssue ? t('validation.reasonMin') : undefined}
      >
        {(control) => (
          <TextArea
            {...control}
            maxLength={MAX_NOTE}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
    </DecisionShell>
  );
}
