import type { HoldReason, OrderHoldReason } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { asNumber, asString, humanize, isMoney } from './order-types';

/** Short chips for lists: which rules put the order on hold. */
export function HoldReasonBadges({ reasons }: { reasons: readonly HoldReason[] }) {
  const { t } = useTranslation();
  if (reasons.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1" aria-label={t('orders.hold.badges')}>
      {reasons.map((reason) => (
        <li key={reason}>
          <Badge variant="warning">{t(`orders.hold.reasons.${reason}`)}</Badge>
        </li>
      ))}
    </ul>
  );
}

/** One value of a hold reason's `data` object, formatted by what it is. */
function DataValue({ name, value }: { name: string; value: unknown }) {
  const formatters = useFormatters();
  if (isMoney(value)) return <>{formatters.money(value.amountMinor, value.currency)}</>;
  if (name === 'duplicateOfOrderId' && typeof value === 'string') {
    return (
      <Link
        to={`/orders/${value}`}
        className="font-medium text-primary underline-offset-4 hover:underline"
      >
        {value.slice(0, 8)}
      </Link>
    );
  }
  const number = asNumber(value);
  if (number !== undefined) {
    return (
      <>{name.endsWith('Bps') ? formatters.percentFromBps(number) : formatters.number(number)}</>
    );
  }
  return <>{asString(value) ?? '—'}</>;
}

/**
 * FE-3.04: why the order is on hold, with the numbers the approver needs (credit limit, balance,
 * excess; the discount and its cap; the earlier order that looks like a duplicate).
 */
export function HoldReasonList({ reasons }: { reasons: readonly OrderHoldReason[] }) {
  const { t } = useTranslation();
  if (reasons.length === 0) return null;
  return (
    <ul className="grid gap-3" aria-label={t('orders.hold.title')}>
      {reasons.map((reason) => {
        const entries = Object.entries(reason.data);
        return (
          <li key={reason.reason} className="grid gap-2 rounded-md border p-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="warning">{t(`orders.hold.reasons.${reason.reason}`)}</Badge>
              <span className="text-sm">{reason.detail}</span>
            </div>
            {entries.length > 0 ? (
              <dl className="grid grid-cols-1 gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                {entries.map(([name, value]) => (
                  <div key={name} className="flex justify-between gap-3">
                    <dt className="text-muted-foreground">
                      {t(`orders.hold.data.${name}`, { defaultValue: humanize(name) })}
                    </dt>
                    <dd className="font-medium" dir="ltr">
                      <DataValue name={name} value={value} />
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
