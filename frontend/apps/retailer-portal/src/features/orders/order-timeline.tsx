import type { PortalOrderTimelineEntry } from '@distributor/api-client';
import { Check, Circle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDisplay } from '../../lib/display';

/** The normal journey, in retailer words; PICKING and PACKED are one step ("Being packed"). */
const JOURNEY = ['SUBMITTED', 'ACCEPTED', 'PICKING', 'DISPATCHED', 'DELIVERED'] as const;
const STEP_OF: Record<string, number> = {
  SUBMITTED: 0,
  UNDER_REVIEW: 0,
  ACCEPTED: 1,
  PICKING: 2,
  PACKED: 2,
  DISPATCHED: 3,
  DELIVERED: 4,
  PARTIALLY_DELIVERED: 4,
};
const ENDED = new Set([
  'REJECTED',
  'CANCELLED',
  'DELIVERY_FAILED',
  'DELIVERED',
  'PARTIALLY_DELIVERED',
]);

/** Vertical tracking timeline: what happened (with times) and, if it is still moving, what is next. */
export function OrderTimeline({
  entries,
  displayStatus,
}: {
  entries: PortalOrderTimelineEntry[];
  displayStatus: string;
}) {
  const { t } = useTranslation();
  const display = useDisplay();
  // Several records of the same retailer-facing step (PICKING, PACKED) read as one.
  const keyOf = (status: string) => (status === 'PACKED' ? 'PICKING' : status);
  const done = entries.filter(
    (entry, index) =>
      index === 0 || keyOf(entry.displayStatus) !== keyOf(entries[index - 1]?.displayStatus ?? ''),
  );
  const current = STEP_OF[displayStatus];
  const upcoming =
    ENDED.has(displayStatus) || current === undefined ? [] : JOURNEY.slice(current + 1);
  return (
    <ol aria-label={t('portal.order.timeline')} className="grid gap-0">
      {done.map((entry, index) => (
        <li key={`${entry.at}:${entry.status}`} className="relative flex gap-3 pb-4">
          <span
            aria-hidden="true"
            className="z-10 flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"
          >
            <Check className="size-4" />
          </span>
          {index < done.length - 1 || upcoming.length > 0 ? (
            <span
              aria-hidden="true"
              className="absolute start-3 top-6 -ms-px h-full w-0.5 bg-border"
            />
          ) : null}
          <div className="grid gap-0.5">
            <p className="font-medium">{t(`portal.status.${entry.displayStatus}`)}</p>
            <p className="text-sm text-muted-foreground">{display.dateTime(entry.at)}</p>
            {entry.reason ? <p className="text-sm">{entry.reason}</p> : null}
          </div>
        </li>
      ))}
      {upcoming.map((step, index) => (
        <li key={step} className="relative flex gap-3 pb-4 text-muted-foreground">
          <span
            aria-hidden="true"
            className="z-10 flex size-6 shrink-0 items-center justify-center rounded-full border bg-background"
          >
            <Circle className="size-3" />
          </span>
          {index < upcoming.length - 1 ? (
            <span
              aria-hidden="true"
              className="absolute start-3 top-6 -ms-px h-full w-0.5 bg-border"
            />
          ) : null}
          <p>
            {t(`portal.status.${step}`)}{' '}
            <span className="text-sm">({t('portal.order.upcoming')})</span>
          </p>
        </li>
      ))}
    </ol>
  );
}
