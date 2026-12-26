import type { TripLine } from '@distributor/api-client';
import { Alert, Badge, Button, cn, Field, Input } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Gift, PackageCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  freeLines,
  initialDraft,
  lineBalance,
  paidLines,
  stepField,
  unbalancedLines,
  toConfirmPayload,
  withField,
  type LineDraft,
  type QuantityField,
} from './confirm-logic';
import type { ConfirmPayload } from './offline/types';
import { QuantityStepper } from './quantity-stepper';

const FIELDS: readonly QuantityField[] = ['delivered', 'short', 'refused'];

function PaidLine({
  line,
  draft,
  onChange,
}: {
  line: TripLine;
  draft: LineDraft;
  onChange: (draft: LineDraft) => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const balance = lineBalance(line, draft);
  const name = line.productName;
  const loaded = formatters.number(line.quantityBase);
  const leftOver = (Number(draft.short) || 0) + (Number(draft.refused) || 0) > 0;
  const message = !balance.ok
    ? balance.difference === null
      ? t('delivery.confirm.enterWholeNumbers')
      : balance.difference > 0
        ? t('delivery.confirm.tooFew', {
            sum: formatters.number(balance.sum ?? 0),
            loaded,
            missing: formatters.number(balance.difference),
          })
        : t('delivery.confirm.tooMany', {
            sum: formatters.number(balance.sum ?? 0),
            loaded,
            extra: formatters.number(-balance.difference),
          })
    : t('delivery.confirm.addsUp', { sum: loaded, loaded });
  return (
    <li
      data-state={balance.ok ? 'balanced' : 'unbalanced'}
      className={cn('grid gap-4 rounded-xl border p-4', !balance.ok && 'border-destructive')}
    >
      <div className="grid gap-0.5">
        <h3 className="text-lg font-semibold">{name}</h3>
        <p className="text-sm text-muted-foreground">
          <span dir="ltr">{line.sku}</span> · {t('delivery.confirm.loaded')}{' '}
          <span className="font-semibold text-foreground">
            {loaded} {line.baseUnit}
          </span>
        </p>
      </div>
      {FIELDS.map((field) => (
        <div key={field} className="flex items-center justify-between gap-3">
          <span className="text-base font-medium">{t(`delivery.confirm.fields.${field}`)}</span>
          <QuantityStepper
            label={t(`delivery.confirm.fieldLabel.${field}`, { name })}
            value={draft[field]}
            invalid={!balance.ok}
            onChange={(value) => onChange(withField(line, draft, field, value))}
            onStep={(delta) => onChange(stepField(line, draft, field, delta))}
          />
        </div>
      ))}
      {leftOver ? (
        <Field label={t('delivery.confirm.reasonLabel', { name })}>
          {(control) => (
            <Input
              {...control}
              maxLength={100}
              className="h-12"
              value={draft.reason}
              onChange={(event) => onChange({ ...draft, reason: event.target.value })}
            />
          )}
        </Field>
      ) : null}
      <p
        role="status"
        className={cn('text-sm font-medium', balance.ok ? 'text-success' : 'text-destructive')}
      >
        {message}
      </p>
    </li>
  );
}

export interface ConfirmFormProps {
  lines: readonly TripLine[];
  submitting?: boolean;
  onSubmit: (payload: ConfirmPayload) => void;
}

/** FE-6.02: count what was handed over; delivered, short and refused must add up per line. */
export function ConfirmForm({ lines, submitting = false, onSubmit }: ConfirmFormProps) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const [drafts, setDrafts] = useState<Readonly<Record<string, LineDraft>>>({});
  const [receivedBy, setReceivedBy] = useState('');
  const paid = paidLines(lines);
  const free = freeLines(lines);
  const bad = unbalancedLines(lines, drafts);

  return (
    <form
      noValidate
      aria-label={t('delivery.confirm.title')}
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (bad.length === 0) onSubmit(toConfirmPayload(lines, drafts, receivedBy));
      }}
    >
      <h2 className="text-lg font-semibold">{t('delivery.confirm.title')}</h2>
      <ul className="grid gap-4">
        {paid.map((line) => (
          <PaidLine
            key={line.orderLineId}
            line={line}
            draft={drafts[line.orderLineId] ?? initialDraft(line)}
            onChange={(draft) =>
              setDrafts((current) => ({ ...current, [line.orderLineId]: draft }))
            }
          />
        ))}
      </ul>

      {free.length > 0 ? (
        <section
          aria-label={t('delivery.confirm.freeTitle')}
          className="grid gap-2 rounded-xl border border-dashed p-4"
        >
          <h3 className="flex items-center gap-2 text-base font-semibold">
            <Gift aria-hidden="true" className="size-4" />
            {t('delivery.confirm.freeTitle')}
          </h3>
          <ul className="grid gap-1">
            {free.map((line) => (
              <li key={line.orderLineId} className="flex items-center justify-between gap-2">
                <span>{line.productName}</span>
                <Badge variant="outline">
                  {formatters.number(line.quantityBase)} {line.baseUnit}
                </Badge>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted-foreground">{t('delivery.confirm.freeNote')}</p>
        </section>
      ) : null}

      <Field label={t('delivery.confirm.receivedBy')} hint={t('delivery.confirm.receivedByHint')}>
        {(control) => (
          <Input
            {...control}
            maxLength={120}
            autoComplete="off"
            className="h-12"
            value={receivedBy}
            onChange={(event) => setReceivedBy(event.target.value)}
          />
        )}
      </Field>

      {bad.length > 0 ? (
        <Alert variant="warning">{t('delivery.confirm.fixLines', { count: bad.length })}</Alert>
      ) : null}
      <Button
        type="submit"
        size="touch"
        className="h-14 text-lg"
        disabled={bad.length > 0}
        loading={submitting}
      >
        <PackageCheck aria-hidden="true" className="size-5" />
        {t('delivery.confirm.submit')}
      </Button>
    </form>
  );
}
