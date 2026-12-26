import type { Order, OrderStatus } from '@distributor/api-client';
import {
  Alert,
  Field,
  FormDialog,
  notifySuccess,
  useFieldErrorText,
  useProblemHandler,
} from '@distributor/ui';
import { zodResolver } from '@hookform/resolvers/zod';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ServerError } from '../master/server-error';
import { cancelNeedsReason, isFulfilmentStatus } from './order-types';
import { TextArea } from './text-area';
import { useOrderActions, type OrderRef, type ReasonAction } from './use-order-actions';

interface Values {
  reason: string;
}

const optionalText = z.string().trim().max(500, 'orders.actions.tooLong');
const requiredText = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(500, 'orders.actions.tooLong');

/**
 * Approve (note), reject (reason required) and cancel (reason, required from ACCEPTED on) in one
 * dialog. `onFailed` may take over an error (e.g. `STOCK_INSUFFICIENT` on approve is shown by the
 * screen as the short-lines panel) and return `true`; every other error stays in the dialog.
 */
export function OrderActionDialog({
  action,
  order,
  open,
  onOpenChange,
  onDone,
  onFailed,
}: {
  action: ReasonAction;
  order: OrderRef & { status: OrderStatus; orderNo: string | null };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone: (order: Order) => void;
  onFailed?: (error: unknown) => boolean;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const fieldError = useFieldErrorText();
  const handleProblem = useProblemHandler();
  const actions = useOrderActions();
  const [busy, setBusy] = useState(false);
  const required = action === 'reject' || (action === 'cancel' && cancelNeedsReason(order.status));
  const form = useForm<Values>({
    resolver: zodResolver(z.object({ reason: required ? requiredText : optionalText })),
    defaultValues: { reason: '' },
  });

  const submit = form.handleSubmit(async ({ reason }) => {
    setBusy(true);
    try {
      const text = reason.trim();
      const done =
        action === 'approve'
          ? await actions.approve(order, text)
          : action === 'reject'
            ? await actions.reject(order, text)
            : await actions.cancel(order, text);
      notifySuccess(t(`orders.actions.${action}Done`));
      form.reset();
      onOpenChange(false);
      onDone(done);
    } catch (error) {
      if (onFailed?.(error)) {
        onOpenChange(false);
        return;
      }
      handleProblem(error, { setError: form.setError, fields: ['reason'] });
    } finally {
      setBusy(false);
    }
  });

  const label = order.orderNo ?? t('orders.draftNo');
  return (
    <FormDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) form.reset();
        onOpenChange(next);
      }}
      title={t(`orders.actions.${action}Title`, { order: label })}
      description={t(`orders.actions.${action}Body`)}
      formId={formId}
      submitLabel={t(`orders.actions.${action}`)}
      loading={busy}
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="grid gap-4">
        {action === 'cancel' && isFulfilmentStatus(order.status) ? (
          <Alert variant="warning">{t('orders.actions.cancelFulfilmentNote')}</Alert>
        ) : null}
        <Field
          label={t(required ? 'orders.actions.reason' : 'orders.actions.noteOptional')}
          error={fieldError(form.formState.errors.reason)}
        >
          {(control) => <TextArea {...control} maxLength={500} {...form.register('reason')} />}
        </Field>
        <ServerError form={form} />
      </form>
    </FormDialog>
  );
}
