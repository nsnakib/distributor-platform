import type { Return } from '@distributor/api-client';
import { Badge, Button } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Check, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { BaseQuantity } from '../stock/product-info';
import { creditTotalMinor } from '../returns/return-logic';
import { ConditionBadge, ReturnStatusBadge } from '../returns/return-status-badge';
import { conditionOf, type CheckInDraft, type Condition, type Decision } from './check-in-logic';

/**
 * One return the driver recorded at the door: its lines with a Good/Damaged toggle and the
 * Approve/Reject choice. Without `onDecide` it is read only (closed trip, result view).
 */
export function CheckInReturnCard({
  ret,
  draft,
  highlighted,
  onDecide,
  onCondition,
}: {
  ret: Return;
  draft: CheckInDraft;
  highlighted: boolean;
  onDecide?: (decision: Decision) => void;
  onCondition?: (lineId: string, condition: Condition) => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const decision = draft.decisions[ret.id];
  const editable = onDecide !== undefined && ret.status === 'REQUESTED';
  return (
    <li
      className={`grid gap-3 rounded-xl border p-4 ${highlighted ? 'border-destructive bg-destructive/5' : ''}`}
      data-missing={highlighted ? 'true' : undefined}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="grid gap-0.5">
          <Link
            to={`/returns/${ret.id}`}
            className="font-semibold text-primary underline-offset-4 hover:underline"
          >
            <span dir="ltr">{ret.returnNo}</span>
          </Link>
          <span className="text-sm text-muted-foreground">
            {ret.retailerName} · <span dir="ltr">{ret.orderNo}</span>
          </span>
          {ret.reason ? <span className="text-sm">{ret.reason}</span> : null}
        </div>
        <ReturnStatusBadge status={ret.status} />
      </div>
      <ul className="grid gap-2" aria-label={t('returns.lines.title')}>
        {ret.lines.map((line) => {
          const condition = conditionOf(draft, line);
          return (
            <li key={line.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                <span className="font-medium">{line.productName}</span>
                <span dir="ltr" className="text-sm text-muted-foreground">
                  <BaseQuantity value={line.quantityBase} /> {line.baseUnit}
                </span>
              </span>
              {editable && onCondition ? (
                <span
                  role="group"
                  aria-label={t('trips.checkIn.conditionFor', { name: line.productName })}
                  className="inline-flex gap-1"
                >
                  {(['GOOD', 'DAMAGED'] as const).map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={condition === value ? 'default' : 'outline'}
                      aria-pressed={condition === value}
                      onClick={() => onCondition(line.id, value)}
                    >
                      {t(`returns.condition.${value}`)}
                    </Button>
                  ))}
                </span>
              ) : (
                <ConditionBadge condition={line.condition} />
              )}
            </li>
          );
        })}
      </ul>
      {editable ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          <span className="text-sm text-muted-foreground">
            {t('trips.checkIn.creditIfApproved', {
              amount: formatters.money(creditTotalMinor(ret.lines), ret.currency),
            })}
          </span>
          <span
            role="group"
            aria-label={t('trips.checkIn.decisionFor', { return: ret.returnNo })}
            className="inline-flex gap-2"
          >
            <Button
              variant={decision === 'APPROVE' ? 'default' : 'outline'}
              aria-pressed={decision === 'APPROVE'}
              onClick={() => onDecide('APPROVE')}
            >
              <Check aria-hidden="true" />
              {t('trips.checkIn.approve')}
            </Button>
            <Button
              variant={decision === 'REJECT' ? 'destructive' : 'outline'}
              aria-pressed={decision === 'REJECT'}
              onClick={() => onDecide('REJECT')}
            >
              <X aria-hidden="true" />
              {t('trips.checkIn.reject')}
            </Button>
          </span>
        </div>
      ) : ret.creditNote ? (
        <div className="flex flex-wrap items-center gap-2 border-t pt-3 text-sm">
          <Badge variant="success">{t('returns.creditNote')}</Badge>
          <span dir="ltr">{ret.creditNote.documentNo}</span>
          <span dir="ltr">
            {formatters.money(ret.creditNote.amount.amountMinor, ret.creditNote.amount.currency)}
          </span>
        </div>
      ) : ret.status === 'REJECTED' ? (
        <p className="border-t pt-3 text-sm text-muted-foreground">
          {t('trips.checkIn.rejectedNote')}
        </p>
      ) : null}
      {highlighted ? (
        <p className="text-sm font-medium text-destructive">{t('trips.checkIn.needDecision')}</p>
      ) : null}
    </li>
  );
}
