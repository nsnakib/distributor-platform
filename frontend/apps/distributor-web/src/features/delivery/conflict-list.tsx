import { isKnownErrorCode, SideSheet, Button } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { getDeliveryRuntime } from './offline/runtime';
import type { ConflictNotice } from './offline/types';
import { formatClock } from './time';

/** The notices of actions the server refused: what happened and that the server's state wins. */
export function ConflictList({
  open,
  onOpenChange,
  conflicts,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  conflicts: readonly ConflictNotice[];
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const { store } = getDeliveryRuntime();
  /** A message of the shared catalogue when we know the code, else the server's own title. */
  const reasonOf = (notice: ConflictNotice) =>
    isKnownErrorCode(notice.problemCode)
      ? t(`errors.codes.${notice.problemCode}`)
      : notice.problemTitle;
  return (
    <SideSheet
      open={open}
      onOpenChange={onOpenChange}
      title={t('delivery.conflicts.title')}
      description={t('delivery.conflicts.description')}
    >
      {conflicts.length === 0 ? (
        <p className="py-6 text-muted-foreground">{t('delivery.conflicts.none')}</p>
      ) : (
        <ul className="grid gap-3 pb-6">
          {conflicts.map((notice) => (
            <li key={notice.id} className="grid gap-2 rounded-xl border border-destructive/50 p-4">
              <p className="flex items-start gap-2 font-semibold">
                <TriangleAlert
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-destructive"
                />
                <span>
                  {t(`delivery.conflicts.types.${notice.type}`)}
                  {notice.stopLabel ? ` · ${notice.stopLabel}` : ''}
                </span>
              </p>
              <p>{reasonOf(notice)}</p>
              {notice.problemDetail ? (
                <p className="text-sm text-muted-foreground">{notice.problemDetail}</p>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {t('delivery.conflicts.serverWins', {
                  time: formatClock(formatters, notice.occurredAt),
                })}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="touch">
                  <Link to={`/delivery/stops/${notice.stopId}`} onClick={() => onOpenChange(false)}>
                    {t('delivery.conflicts.openStop')}
                  </Link>
                </Button>
                <Button
                  variant="secondary"
                  size="touch"
                  onClick={() => void store.dismissConflict(notice.id)}
                >
                  {t('delivery.conflicts.dismiss')}
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </SideSheet>
  );
}
