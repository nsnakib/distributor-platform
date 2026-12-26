import {
  invalidateApiPath,
  useCreateReturn,
  type Order,
  type Return,
  type ReturnLineInput,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  NativeSelect,
  notifySuccess,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { TextArea } from '../orders/text-area';
import { checkQuantity, type RecordLineDraft } from './return-logic';
import { useReturnableLines } from './use-returnable-lines';

const MAX_REASON = 500;

/**
 * FE-6.04: record goods a retailer sends back for a delivered order. Quantities are in base units
 * and capped at what was delivered and not yet claimed by another return.
 */
export function RecordReturnDialog({
  order,
  onClose,
  onCreated,
}: {
  order: Order;
  onClose: () => void;
  onCreated: (ret: Return) => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const create = useCreateReturn();
  const idempotency = useFormIdempotencyKey();
  const returnable = useReturnableLines(order, true);
  const [drafts, setDrafts] = useState<Record<string, RecordLineDraft>>({});
  const [reason, setReason] = useState('');
  const [showProblems, setShowProblems] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const draftOf = (lineId: string): RecordLineDraft =>
    drafts[lineId] ?? { quantity: '', condition: 'GOOD' };
  const change = (lineId: string, patch: Partial<RecordLineDraft>) =>
    setDrafts((current) => ({ ...current, [lineId]: { ...draftOf(lineId), ...patch } }));

  const checked = order.lines.map((line) => {
    const max = returnable.maxFor(line.id, line.quantityBase);
    return { line, max, check: checkQuantity(draftOf(line.id).quantity, max) };
  });
  const chosen = checked.filter((entry) => entry.check.value !== null && !entry.check.problem);
  const hasProblem = checked.some((entry) => entry.check.problem !== undefined);

  const submit = async () => {
    setShowProblems(true);
    if (hasProblem || chosen.length === 0) return;
    const lines: ReturnLineInput[] = chosen.map(({ line, check }) => ({
      orderLineId: line.id,
      quantityBase: check.value ?? 0,
      condition: draftOf(line.id).condition,
    }));
    const body = { orderId: order.id, lines, ...(reason.trim() ? { reason: reason.trim() } : {}) };
    setProblem(null);
    try {
      const response = await create.mutateAsync({
        data: body,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(body)) },
      });
      idempotency.settle();
      await Promise.all([
        invalidateApiPath(queryClient, '/api/v1/returns'),
        invalidateApiPath(queryClient, '/api/v1/orders'),
      ]);
      notifySuccess(t('returns.record.done'));
      onCreated(response.data);
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('returns.record.title', { order: order.orderNo ?? '' })}</DialogTitle>
          <DialogDescription>{t('returns.record.body')}</DialogDescription>
        </DialogHeader>
        {returnable.loading ? (
          <p className="text-sm text-muted-foreground">{t('returns.record.loading')}</p>
        ) : (
          <ul className="grid gap-3" aria-label={t('returns.record.linesLabel')}>
            {checked.map(({ line, max, check }) => {
              const draft = draftOf(line.id);
              const quantityId = `return-qty-${line.id}`;
              const error =
                showProblems && check.problem
                  ? check.problem === 'tooMany'
                    ? t('returns.record.tooMany', { max: formatters.number(max) })
                    : t('returns.record.invalid')
                  : undefined;
              return (
                <li key={line.id} className="grid gap-2 rounded-lg border p-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      <span className="font-medium">{line.productName}</span>{' '}
                      <span dir="ltr" className="text-sm text-muted-foreground">
                        {line.sku}
                      </span>
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {t('returns.record.canReturn', { max: formatters.number(max) })}
                    </span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      id={quantityId}
                      label={t('returns.record.quantityFor', { name: line.productName })}
                      error={error}
                    >
                      {(control) => (
                        <Input
                          {...control}
                          inputMode="numeric"
                          dir="ltr"
                          disabled={max === 0}
                          value={draft.quantity}
                          onChange={(event) => change(line.id, { quantity: event.target.value })}
                        />
                      )}
                    </Field>
                    <Field label={t('returns.record.conditionFor', { name: line.productName })}>
                      {(control) => (
                        <NativeSelect
                          {...control}
                          value={draft.condition}
                          onChange={(event) =>
                            change(line.id, {
                              condition: event.target.value === 'DAMAGED' ? 'DAMAGED' : 'GOOD',
                            })
                          }
                        >
                          <option value="GOOD">{t('returns.condition.GOOD')}</option>
                          <option value="DAMAGED">{t('returns.condition.DAMAGED')}</option>
                        </NativeSelect>
                      )}
                    </Field>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {showProblems && chosen.length === 0 && !hasProblem ? (
          <Alert variant="warning">{t('returns.record.needLine')}</Alert>
        ) : null}
        <Field label={t('returns.record.reason')}>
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
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            loading={create.isPending}
            disabled={returnable.loading}
            onClick={() => void submit()}
          >
            {t('returns.record.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
