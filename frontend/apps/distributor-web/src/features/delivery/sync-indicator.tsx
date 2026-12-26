import { Badge, cn } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Loader2, Wifi, WifiOff } from 'lucide-react';
import { useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useOnline } from '../../lib/use-online';
import { ConflictList } from './conflict-list';
import { getDeliveryRuntime } from './offline/runtime';
import { formatClock } from './time';
import { useDeliverySnapshot } from './use-delivery-data';

/** Header strip: online or offline, how many actions wait, syncing, last sync, conflicts. */
export function SyncIndicator() {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const online = useOnline();
  const { engine } = getDeliveryRuntime();
  const sync = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);
  const { snapshot } = useDeliverySnapshot();
  const [showConflicts, setShowConflicts] = useState(false);
  const waiting = snapshot.actions.length;
  const conflicts = snapshot.conflicts.length;

  return (
    <div
      aria-label={t('delivery.sync.label')}
      className="mx-auto flex max-w-xl flex-wrap items-center gap-2 px-3 pb-2 text-sm"
    >
      <span role="status" className="flex flex-wrap items-center gap-2">
        <Badge variant={online ? 'success' : 'warning'} className="px-2.5 py-1 text-sm">
          {online ? (
            <Wifi aria-hidden="true" className="size-4" />
          ) : (
            <WifiOff aria-hidden="true" className="size-4" />
          )}
          {online ? t('delivery.sync.online') : t('delivery.sync.offline')}
        </Badge>
        {waiting > 0 ? (
          <Badge variant="outline" className="px-2.5 py-1 text-sm">
            {t('delivery.sync.waiting', { count: waiting })}
          </Badge>
        ) : null}
        {sync.syncing ? (
          <Badge variant="default" className="px-2.5 py-1 text-sm">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            {t('delivery.sync.syncing')}
          </Badge>
        ) : null}
        {sync.lastSyncedAt ? (
          <span className="text-muted-foreground">
            {t('delivery.sync.lastSynced', { time: formatClock(formatters, sync.lastSyncedAt) })}
          </span>
        ) : null}
        {sync.failing && online ? (
          <span className="text-muted-foreground">{t('delivery.sync.retrying')}</span>
        ) : null}
      </span>
      {conflicts > 0 ? (
        <button
          type="button"
          className={cn(
            'ms-auto inline-flex min-h-touch items-center rounded-md focus-visible:outline-2 focus-visible:outline-ring',
          )}
          aria-haspopup="dialog"
          onClick={() => setShowConflicts(true)}
        >
          <Badge variant="destructive" className="px-2.5 py-1 text-sm">
            {t('delivery.sync.conflicts', { count: conflicts })}
          </Badge>
        </button>
      ) : null}
      <ConflictList
        open={showConflicts && conflicts > 0}
        onOpenChange={setShowConflicts}
        conflicts={snapshot.conflicts}
      />
    </div>
  );
}
