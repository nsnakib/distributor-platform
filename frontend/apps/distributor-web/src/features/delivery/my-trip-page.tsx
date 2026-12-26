import { useMarkTripReturned } from '@distributor/api-client';
import {
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ChevronRight, Phone, Truck, WifiOff } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { useOnline } from '../../lib/use-online';
import { deliveryIdsOf } from './delivery-errors';
import { getDeliveryRuntime } from './offline/runtime';
import { StopStatusChip, WaitingChip } from './status-chip';
import { formatClock } from './time';
import { returnBlock, type StopView, type TripView } from './stop-model';
import { refreshTrips, useTripRefresh, useTrips } from './use-delivery-data';
import { hasCode } from '../fulfilment/fulfilment-errors';

const shortAddress = (stop: StopView): string =>
  [stop.stop.retailer.addressLine1, stop.stop.retailer.city]
    .filter((part): part is string => Boolean(part))
    .join(', ');

function StopRow({ stop }: { stop: StopView }) {
  const { t } = useTranslation();
  const phone = stop.stop.retailer.phone;
  const address = shortAddress(stop);
  return (
    <li className="flex items-stretch gap-2 rounded-xl border">
      <Link
        to={`/delivery/stops/${stop.id}`}
        className="grid min-h-16 flex-1 gap-1 rounded-xl p-3 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="flex items-center justify-between gap-2">
          <span className="text-lg font-semibold">
            <span className="me-2 text-muted-foreground">{stop.stop.stopSequence}.</span>
            {stop.stop.retailer.name}
          </span>
          <ChevronRight
            aria-hidden="true"
            className="size-5 shrink-0 text-muted-foreground rtl:rotate-180"
          />
        </span>
        {address ? <span className="text-sm text-muted-foreground">{address}</span> : null}
        <span className="flex flex-wrap items-center gap-2">
          <StopStatusChip status={stop.status} />
          {stop.queued.length > 0 ? <WaitingChip /> : null}
          <span className="text-sm text-muted-foreground">{stop.stop.orderNo}</span>
        </span>
      </Link>
      {phone ? (
        <a
          href={`tel:${phone.replace(/\s+/g, '')}`}
          aria-label={t('delivery.stop.call', { name: stop.stop.retailer.name })}
          className="flex min-w-14 items-center justify-center rounded-e-xl border-s text-primary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Phone aria-hidden="true" className="size-5" />
        </a>
      ) : null}
    </li>
  );
}

function BackAtWarehouse({
  view,
  online,
  onReturned,
}: {
  view: TripView;
  online: boolean;
  onReturned: (tripNo: string) => void;
}) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const mark = useMarkTripReturned();
  const key = useFormIdempotencyKey();
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<{ message: string; stops: string[] } | null>(null);
  const block = returnBlock(view, online);
  const { store } = getDeliveryRuntime();

  const run = async () => {
    setProblem(null);
    try {
      await mark.mutateAsync({
        id: view.trip.id,
        headers: { 'Idempotency-Key': key.keyFor(view.trip.id) },
      });
      key.settle();
      setConfirming(false);
      onReturned(view.trip.tripNo);
      await refreshTrips(store);
    } catch (error) {
      key.settle(error);
      setConfirming(false);
      const ids = deliveryIdsOf(error);
      setProblem({
        message: describe(error),
        stops: ids.flatMap((id) => {
          const stop = view.stops.find((candidate) => candidate.id === id);
          return stop ? [stop.stop.retailer.name] : [];
        }),
      });
      if (hasCode(error, 'DELIVERIES_UNRESOLVED', 'TRIP_INVALID_TRANSITION')) {
        await refreshTrips(store).catch(() => undefined);
      }
    }
  };

  const explainId = `back-block-${view.trip.id}`;
  return (
    <div className="grid gap-3">
      {problem ? (
        <Alert variant="destructive" title={problem.message}>
          {problem.stops.length > 0 ? (
            <>
              {t('delivery.trip.unresolvedStops')} {problem.stops.join(', ')}
            </>
          ) : null}
        </Alert>
      ) : null}
      <Button
        type="button"
        size="touch"
        className="h-14 text-lg"
        disabled={block !== null}
        aria-describedby={block ? explainId : undefined}
        loading={mark.isPending}
        onClick={() => setConfirming(true)}
      >
        <Truck aria-hidden="true" className="size-5" />
        {t('delivery.trip.backAtWarehouse')}
      </Button>
      {block ? (
        <p id={explainId} className="text-sm text-muted-foreground">
          {t(`delivery.trip.blocked.${block.kind}`, {
            count: 'count' in block ? block.count : 0,
          })}
        </p>
      ) : null}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('delivery.trip.confirmReturnTitle')}
        description={t('delivery.trip.confirmReturnBody', { trip: view.trip.tripNo })}
        confirmLabel={t('delivery.trip.backAtWarehouse')}
        loading={mark.isPending}
        onConfirm={() => void run()}
      />
    </div>
  );
}

function TripSection({
  view,
  online,
  onReturned,
}: {
  view: TripView;
  online: boolean;
  onReturned: (tripNo: string) => void;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const total = view.stops.length;
  const done = total - view.pending;
  return (
    <section aria-label={view.trip.tripNo} className="grid gap-4">
      <div className="grid gap-1">
        <h2 className="text-xl font-semibold">
          {view.trip.routeName} · {view.trip.tripNo}
        </h2>
        <p className="text-sm text-muted-foreground">
          {formatters.date(view.trip.tripDate)}
          {view.trip.vehicleNote ? ` · ${view.trip.vehicleNote}` : ''}
        </p>
      </div>
      <div className="grid gap-1">
        <p className="text-base font-medium">
          {t('delivery.trip.progress', {
            done: formatters.number(done),
            total: formatters.number(total),
          })}
        </p>
        <div
          role="progressbar"
          aria-label={t('delivery.trip.progressLabel')}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
          className="h-2 overflow-hidden rounded-full bg-secondary"
        >
          <div
            className="h-full bg-primary"
            style={{ width: `${total === 0 ? 0 : (done / total) * 100}%` }}
          />
        </div>
      </div>
      <ol className="grid gap-3" aria-label={t('delivery.trip.stops')}>
        {view.stops.map((stop) => (
          <StopRow key={stop.id} stop={stop} />
        ))}
      </ol>
      <BackAtWarehouse view={view} online={online} onReturned={onReturned} />
    </section>
  );
}

/** FE-6.01: today's dispatched trip with its stops, readable from the phone's storage offline. */
export function MyTripPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const online = useOnline();
  const { trips, ready } = useTrips();
  const refresh = useTripRefresh();
  const formatters = useFormatters();
  const [returned, setReturned] = useState<string | null>(null);

  useEffect(() => {
    // Fetch the stop screen's code now, while online, so a stop opens even if the network drops.
    void import('./stop-page').catch(() => undefined);
  }, []);

  if (!ready || (trips.length === 0 && refresh.isPending && online)) return <PageSkeleton />;
  const savedAt = trips[0]?.cachedAt;

  return (
    <div className="grid gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">{t('delivery.trip.title')}</h1>
      {returned ? (
        <Alert variant="success" title={t('delivery.trip.returnedTitle', { trip: returned })}>
          {t('delivery.trip.returnedBody')}
        </Alert>
      ) : null}
      {refresh.isError ? (
        trips.length === 0 ? (
          <ErrorState
            message={describe(refresh.error)}
            requestId={refresh.error.requestId}
            onRetry={() => void refresh.refetch()}
          />
        ) : (
          <Alert variant="warning">{t('delivery.trip.refreshFailed')}</Alert>
        )
      ) : null}
      {!online && savedAt ? (
        <Alert variant="info">
          <WifiOff aria-hidden="true" className="me-2 inline size-4" />
          {t('delivery.trip.savedData', { time: formatClock(formatters, savedAt) })}
        </Alert>
      ) : null}
      {trips.length === 0 && !refresh.isError ? (
        <EmptyState
          title={online ? t('delivery.trip.empty') : t('delivery.trip.emptyOffline')}
          description={online ? t('delivery.trip.emptyBody') : t('delivery.trip.emptyOfflineBody')}
          action={
            online ? (
              <Button
                variant="outline"
                size="touch"
                loading={refresh.isFetching}
                onClick={() => void refresh.refetch()}
              >
                {t('common.retry')}
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {trips.map((view) => (
        <TripSection key={view.trip.id} view={view} online={online} onReturned={setReturned} />
      ))}
    </div>
  );
}
