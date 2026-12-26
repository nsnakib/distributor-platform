import type { PickTaskLine } from '@distributor/api-client';
import { Badge, Button, cn, Field, Input, NativeSelect } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Check, Gift, Minus, Plus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { BaseQuantity, QuantityBreakdown } from '../stock/product-info';
import {
  draftIssue,
  isDirty,
  isShort,
  SHORT_REASONS,
  stepQuantity,
  type LineDraft,
} from './pick-logic';

export interface PickLineCardProps {
  line: PickTaskLine;
  draft: LineDraft;
  onDraftChange: (draft: LineDraft) => void;
  /** True while the task is IN_PROGRESS and the person may record. */
  editable: boolean;
  /** The line a scan just matched. */
  highlighted: boolean;
  /** Completing was refused because this line has no recorded quantity. */
  missing: boolean;
  /** The person pressed Record and the draft is still not valid. */
  showIssue: boolean;
  saving: boolean;
  /** A refusal of the server for this line. */
  error: string | undefined;
  onRecord: () => void;
  /** Lets the screen focus the quantity input when a scan matches. */
  registerInput: (element: HTMLInputElement | null) => void;
}

/** One line of a pick task as a large touch card: what to pick, what was picked, the stepper. */
export function PickLineCard({
  line,
  draft,
  onDraftChange,
  editable,
  highlighted,
  missing,
  showIssue,
  saving,
  error,
  onRecord,
  registerInput,
}: PickLineCardProps) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const name = line.productName;
  const recorded = line.quantityPickedBase !== null;
  const dirty = isDirty(line, draft);
  const short = isShort(line, draft);
  const issue = showIssue ? draftIssue(line, draft) : null;
  const quantityError =
    issue === 'quantityRequired' || issue === 'quantityInvalid'
      ? t('validation.integer')
      : issue === 'exceeds'
        ? t('picking.errors.exceeds', { max: formatters.number(line.quantityToPickBase) })
        : undefined;
  const reasonError = issue === 'reasonRequired' ? t('picking.line.reasonRequired') : undefined;

  return (
    <li
      data-state={missing ? 'missing' : highlighted ? 'scanned' : recorded ? 'recorded' : 'open'}
      className={cn(
        'grid gap-4 rounded-xl border p-4',
        highlighted && 'border-primary ring-2 ring-primary',
        missing && 'border-destructive ring-2 ring-destructive',
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <h3 className="text-lg font-semibold">{name}</h3>
          <span dir="ltr" className="text-sm text-muted-foreground">
            {line.sku}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {line.isFree ? (
            <Badge variant="outline">
              <Gift aria-hidden="true" />
              {t('picking.line.free')}
            </Badge>
          ) : null}
          {missing ? (
            <Badge variant="destructive">{t('picking.line.missing')}</Badge>
          ) : dirty ? (
            <Badge variant="warning">{t('picking.line.unsaved')}</Badge>
          ) : recorded ? (
            <Badge variant="success">
              <Check aria-hidden="true" />
              {t('picking.line.recorded')}
            </Badge>
          ) : (
            <Badge variant="secondary">{t('picking.line.notRecorded')}</Badge>
          )}
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-4">
        <div className="grid gap-0.5">
          <dt className="text-sm text-muted-foreground">{t('picking.line.toPick')}</dt>
          <dd className="text-2xl font-semibold">
            <BaseQuantity value={line.quantityToPickBase} />{' '}
            <span className="text-base font-normal text-muted-foreground">{line.baseUnit}</span>
          </dd>
          <dd>
            <QuantityBreakdown productId={line.productId} quantityBase={line.quantityToPickBase} />
          </dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-sm text-muted-foreground">{t('picking.line.picked')}</dt>
          <dd className="text-2xl font-semibold">
            {recorded ? (
              <>
                <BaseQuantity value={line.quantityPickedBase ?? 0} />{' '}
                <span className="text-base font-normal text-muted-foreground">{line.baseUnit}</span>
              </>
            ) : (
              '—'
            )}
          </dd>
          {recorded ? (
            <dd className="grid gap-0.5">
              <QuantityBreakdown
                productId={line.productId}
                quantityBase={line.quantityPickedBase ?? 0}
              />
              {line.shortReason ? (
                <span className="text-sm text-muted-foreground">
                  {t(`picking.reasons.${line.shortReason}`)}
                </span>
              ) : null}
            </dd>
          ) : null}
        </div>
      </dl>

      {editable ? (
        <div className="grid gap-4 border-t pt-4">
          <Field label={t('picking.line.quantityLabel', { name })} error={quantityError}>
            {(control) => (
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  aria-label={t('picking.line.decrease', { name })}
                  disabled={saving}
                  onClick={() =>
                    onDraftChange({ ...draft, quantity: stepQuantity(line, draft, -1) })
                  }
                >
                  <Minus aria-hidden="true" />
                </Button>
                <Input
                  {...control}
                  ref={registerInput}
                  dir="ltr"
                  inputMode="numeric"
                  autoComplete="off"
                  className="h-11 max-w-32 text-center text-xl"
                  value={draft.quantity}
                  disabled={saving}
                  onChange={(event) => onDraftChange({ ...draft, quantity: event.target.value })}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="touch"
                  aria-label={t('picking.line.increase', { name })}
                  disabled={saving}
                  onClick={() =>
                    onDraftChange({ ...draft, quantity: stepQuantity(line, draft, 1) })
                  }
                >
                  <Plus aria-hidden="true" />
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="touch"
                  aria-label={t('picking.line.pickAllLabel', { name })}
                  disabled={saving}
                  onClick={() =>
                    onDraftChange({
                      ...draft,
                      quantity: String(line.quantityToPickBase),
                      reason: '',
                    })
                  }
                >
                  {t('picking.line.pickAll')}
                </Button>
              </div>
            )}
          </Field>

          {short ? (
            <>
              <Field label={t('picking.line.reasonLabel', { name })} error={reasonError}>
                {(control) => (
                  <NativeSelect
                    {...control}
                    className="h-11"
                    value={draft.reason}
                    disabled={saving}
                    onChange={(event) =>
                      onDraftChange({
                        ...draft,
                        reason: SHORT_REASONS.find((reason) => reason === event.target.value) ?? '',
                      })
                    }
                  >
                    <option value="">{t('picking.line.reasonChoose')}</option>
                    {SHORT_REASONS.map((reason) => (
                      <option key={reason} value={reason}>
                        {t(`picking.reasons.${reason}`)}
                      </option>
                    ))}
                  </NativeSelect>
                )}
              </Field>
              <Field label={t('picking.line.noteLabel', { name })}>
                {(control) => (
                  <Input
                    {...control}
                    maxLength={500}
                    value={draft.note}
                    disabled={saving}
                    onChange={(event) => onDraftChange({ ...draft, note: event.target.value })}
                  />
                )}
              </Field>
            </>
          ) : null}

          {error ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {error}
            </p>
          ) : null}
          {missing && !dirty ? (
            <p className="text-sm font-medium text-destructive">{t('picking.line.missingHint')}</p>
          ) : null}
          <Button
            type="button"
            size="touch"
            loading={saving}
            aria-label={t('picking.line.recordLabel', { name })}
            onClick={onRecord}
          >
            {t('picking.line.record')}
          </Button>
        </div>
      ) : null}
    </li>
  );
}
