import {
  useApproveStockAdjustment,
  useRejectStockAdjustment,
  invalidateApiPath,
  type StockAdjustment,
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
  notifySuccess,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { BaseQuantity, ProductLabel } from './product-info';
import { stockErrorCode, useStockErrorMessage } from './stock-errors';

export type Decision = 'approve' | 'reject';

const MAX_REASON = 500;

/**
 * Approve or reject one pending adjustment. A refusal stays in the dialog with its reason:
 * ADJUSTMENT_SELF_APPROVAL (someone else must approve), ADJUSTMENT_INVALID_TRANSITION (already
 * decided; the list is refreshed behind the dialog) and STOCK_INSUFFICIENT (taking this stock out
 * would go below what is reserved).
 */
export function DecisionDialog({
  adjustment,
  decision,
  onClose,
}: {
  adjustment: StockAdjustment;
  decision: Decision;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const message = useStockErrorMessage();
  const approve = useApproveStockAdjustment();
  const reject = useRejectStockAdjustment();
  const idempotency = useFormIdempotencyKey();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const busy = approve.isPending || reject.isPending;
  const sign = adjustment.direction === 'OUT' ? -1 : 1;

  const run = async () => {
    const trimmed = reason.trim();
    if (decision === 'reject' && trimmed === '') {
      setReasonError(true);
      return;
    }
    setProblem(null);
    try {
      const headers = { 'Idempotency-Key': idempotency.keyFor(`${decision}:${trimmed}`) };
      if (decision === 'approve') await approve.mutateAsync({ id: adjustment.id, headers });
      else await reject.mutateAsync({ id: adjustment.id, data: { reason: trimmed }, headers });
      idempotency.settle();
      await invalidateApiPath(queryClient, '/api/v1/stock');
      notifySuccess(
        decision === 'approve' ? t('stock.adjustments.approved') : t('stock.adjustments.rejected'),
      );
      onClose();
    } catch (error) {
      idempotency.settle(error);
      setProblem(message(error));
      if (stockErrorCode(error) === 'ADJUSTMENT_INVALID_TRANSITION') {
        // Someone decided it first: show the current state behind this dialog.
        setStale(true);
        void invalidateApiPath(queryClient, '/api/v1/stock/adjustments');
      }
    }
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {decision === 'approve'
              ? t('stock.adjustments.approveTitle')
              : t('stock.adjustments.rejectTitle')}
          </DialogTitle>
          <DialogDescription>
            {decision === 'approve'
              ? t('stock.adjustments.approveBody')
              : t('stock.adjustments.rejectBody')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
          <ProductLabel productId={adjustment.productId} />
          <BaseQuantity value={sign * adjustment.quantityBase} signed />
        </div>
        {decision === 'reject' ? (
          <Field
            label={t('stock.adjustments.rejectReason')}
            error={reasonError ? t('validation.required') : undefined}
          >
            {(control) => (
              <Input
                {...control}
                maxLength={MAX_REASON}
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setReasonError(false);
                }}
              />
            )}
          </Field>
        ) : null}
        {problem ? <Alert variant="destructive">{problem}</Alert> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            {stale ? t('common.close') : t('common.cancel')}
          </Button>
          {stale ? null : (
            <Button
              variant={decision === 'approve' ? 'default' : 'destructive'}
              loading={busy}
              onClick={() => void run()}
            >
              {decision === 'approve'
                ? t('stock.adjustments.approve')
                : t('stock.adjustments.reject')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
