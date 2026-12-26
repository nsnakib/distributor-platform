import {
  invalidateApiPath,
  useApproveReturn,
  useReceiveReturn,
  useRejectReturn,
  type Return,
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
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { hasCode } from '../fulfilment/fulfilment-errors';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { TextArea } from '../orders/text-area';
import { useActiveWarehouses } from '../stock/warehouse-options';
import { creditTotalMinor, damagedLinesOf } from './return-logic';

const MAX_TEXT = 500;

export type ReturnDecision = 'approve' | 'reject' | 'receive';

/** Everything a decision changes: returns, their orders, stock, the ledger and trip sheets. */
const refreshAfterDecision = async (queryClient: ReturnType<typeof useQueryClient>) => {
  await Promise.all(
    ['/api/v1/returns', '/api/v1/orders', '/api/v1/stock', '/api/v1/receivables'].map((path) =>
      invalidateApiPath(queryClient, path),
    ),
  );
};

function DecisionShell({
  title,
  description,
  children,
  problem,
  stale,
  busy,
  submitLabel,
  destructive = false,
  onSubmit,
  onClose,
}: {
  title: string;
  description: string;
  children?: ReactNode;
  problem: string | null;
  stale: boolean;
  busy: boolean;
  submitLabel: string;
  destructive?: boolean;
  onSubmit: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {stale ? t('common.close') : t('common.cancel')}
          </Button>
          {stale ? null : (
            <Button
              variant={destructive ? 'destructive' : 'default'}
              loading={busy}
              onClick={onSubmit}
            >
              {submitLabel}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Approve (optional note), reject (reason required) or receive (warehouse, credit amount) one
 * return. A refusal stays in the dialog with its wording; RETURN_INVALID_TRANSITION means someone
 * decided first, so the screen behind refreshes and only Close is offered.
 */
export function ReturnDecisionDialog({
  decision,
  ret,
  onClose,
}: {
  decision: ReturnDecision;
  ret: Return;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const approve = useApproveReturn();
  const reject = useRejectReturn();
  const receive = useReceiveReturn();
  const idempotency = useFormIdempotencyKey();
  const warehouses = useActiveWarehouses();
  const [text, setText] = useState('');
  const [textError, setTextError] = useState(false);
  const [warehouseId, setWarehouseId] = useState(ret.warehouseId);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = approve.isPending || reject.isPending || receive.isPending;
  const credit = creditTotalMinor(ret.lines);
  const damaged = damagedLinesOf(ret);

  const run = async () => {
    const trimmed = text.trim();
    if (decision === 'reject' && trimmed === '') {
      setTextError(true);
      return;
    }
    setProblem(null);
    const fingerprint = `${decision}:${trimmed}:${warehouseId}`;
    const headers = { 'Idempotency-Key': idempotency.keyFor(fingerprint) };
    try {
      if (decision === 'approve') {
        await approve.mutateAsync({ id: ret.id, data: trimmed ? { note: trimmed } : {}, headers });
      } else if (decision === 'reject') {
        await reject.mutateAsync({ id: ret.id, data: { reason: trimmed }, headers });
      } else {
        await receive.mutateAsync({ id: ret.id, data: { warehouseId }, headers });
      }
      idempotency.settle();
      await refreshAfterDecision(queryClient);
      notifySuccess(t(`returns.actions.${decision}Done`));
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setProblem(describe(error));
      if (hasCode(error, 'RETURN_INVALID_TRANSITION')) {
        setStale(true);
        void invalidateApiPath(queryClient, '/api/v1/returns');
      }
    }
  };

  const warehouseName = warehouses.byId.get(warehouseId)?.name;
  return (
    <DecisionShell
      title={t(`returns.actions.${decision}Title`, { return: ret.returnNo })}
      description={t(`returns.actions.${decision}Body`)}
      problem={problem}
      stale={stale}
      busy={busy}
      submitLabel={t(`returns.actions.${decision}`)}
      destructive={decision === 'reject'}
      onSubmit={() => void run()}
      onClose={onClose}
    >
      {decision === 'receive' ? (
        <div className="grid gap-4">
          {warehouses.canRead && warehouses.options.length > 0 ? (
            <Field label={t('returns.actions.warehouse')}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={warehouseId}
                  onChange={(event) => setWarehouseId(event.target.value)}
                >
                  {warehouses.options.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          ) : (
            <p className="text-sm">
              {t('returns.actions.warehouseFixed', { name: warehouseName ?? '—' })}
            </p>
          )}
          <Alert variant="info">
            {t('returns.actions.creditPosted', {
              amount: formatters.money(credit, ret.currency),
              retailer: ret.retailerName,
            })}
          </Alert>
          {damaged.length > 0 ? (
            <Alert variant="warning" title={t('returns.actions.writeOffTitle')}>
              <ul className="list-disc ps-4">
                {damaged.map((line) => (
                  <li key={line.id}>
                    {line.productName} ·{' '}
                    <span dir="ltr">
                      {formatters.number(line.quantityBase)} {line.baseUnit}
                    </span>
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
        </div>
      ) : decision === 'reject' ? (
        <Field
          label={t('returns.actions.rejectReason')}
          error={textError ? t('validation.required') : undefined}
        >
          {(control) => (
            <TextArea
              {...control}
              maxLength={MAX_TEXT}
              value={text}
              onChange={(event) => {
                setText(event.target.value);
                setTextError(false);
              }}
            />
          )}
        </Field>
      ) : (
        <Field label={t('returns.actions.noteOptional')}>
          {(control) => (
            <Input
              {...control}
              maxLength={MAX_TEXT}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
      )}
    </DecisionShell>
  );
}
