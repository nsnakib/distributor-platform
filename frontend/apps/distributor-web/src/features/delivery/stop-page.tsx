import { getDelivery } from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';
import {
  Alert,
  Button,
  Card,
  CardContent,
  EmptyState,
  notifyError,
  notifySuccess,
  PageSkeleton,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import {
  ArrowLeft,
  Banknote,
  Gift,
  PackageX,
  Phone,
  Undo2,
  Receipt,
  TriangleAlert,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { useOnline } from '../../lib/use-online';
import { CollectDialog } from './collect-dialog';
import { ConfirmForm } from './confirm-form';
import { FailDialog } from './fail-dialog';
import { getDeliveryRuntime } from './offline/runtime';
import type { CollectPayload, ConfirmPayload, FailPayload, ReturnPayload } from './offline/types';
import { ReturnDialog, type ReturnOption } from './return-dialog';
import {
  adjustments,
  collectionsOf,
  confirmationOf,
  deliveredByLine,
  returnedByLine,
  returnsOf,
} from './stop-activity';
import { findStop, isResolved, type StopView } from './stop-model';
import { StopStatusChip, WaitingChip } from './status-chip';
import { useTrips } from './use-delivery-data';

const addressOf = (stop: StopView): string =>
  [
    stop.stop.retailer.addressLine1,
    stop.stop.retailer.addressLine2,
    stop.stop.retailer.city,
    stop.stop.retailer.region,
    stop.stop.retailer.postalCode,
  ]
    .filter((part): part is string => Boolean(part))
    .join(', ');

function StopHeader({ stop }: { stop: StopView }) {
  const { t } = useTranslation();
  const address = addressOf(stop);
  const phone = stop.stop.retailer.phone;
  return (
    <section className="grid gap-3" aria-label={t('delivery.stop.details')}>
      <div className="grid gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{stop.stop.retailer.name}</h1>
        <p className="text-sm text-muted-foreground">
          {t('delivery.stop.stopNumber', { n: stop.stop.stopSequence })} · {stop.stop.orderNo} ·{' '}
          {stop.tripNo}
        </p>
        {address ? (
          <p>{address}</p>
        ) : (
          <p className="text-muted-foreground">{t('delivery.stop.noAddress')}</p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <StopStatusChip status={stop.status} />
        {stop.queued.length > 0 ? <WaitingChip /> : null}
      </div>
      {phone ? (
        <Button asChild variant="outline" size="touch" className="justify-self-start">
          <a href={`tel:${phone.replace(/\s+/g, '')}`}>
            <Phone aria-hidden="true" />
            {t('delivery.stop.call', { name: stop.stop.retailer.name })}
          </a>
        </Button>
      ) : null}
    </section>
  );
}

function ResultSummary({ stop }: { stop: StopView }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const confirmation = confirmationOf(stop);
  const changed = adjustments(stop);
  const failed = stop.status === 'FAILED';
  const failure = stop.queued.find((action) => action.type === 'FAIL');
  const failureHistory = stop.history.find((entry) => entry.type === 'FAIL');
  const failPayload = (failure?.payload ?? failureHistory?.payload) as FailPayload | undefined;
  const reason = failPayload?.reason ?? stop.delivery?.failureReason ?? null;
  return (
    <section className="grid gap-4" aria-label={t('delivery.result.title')}>
      <h2 className="text-lg font-semibold">{t('delivery.result.title')}</h2>
      {failed ? (
        <Alert variant="destructive" title={t('delivery.result.failed')}>
          {reason ? t(`delivery.fail.reasons.${reason}`) : null}
          {failPayload?.note ? <span className="block">{failPayload.note}</span> : null}
        </Alert>
      ) : null}
      {stop.invoice ? (
        <Card>
          <CardContent className="flex items-center gap-3 pt-6">
            <Receipt aria-hidden="true" className="size-6 text-muted-foreground" />
            <div className="grid">
              <span className="text-sm text-muted-foreground">{t('delivery.result.invoice')}</span>
              <span className="text-lg font-semibold">
                <span dir="ltr">{stop.invoice.invoiceNo}</span>
                {' · '}
                {formatters.money(stop.invoice.amount.amountMinor, stop.invoice.amount.currency)}
              </span>
            </div>
          </CardContent>
        </Card>
      ) : confirmation && !confirmation.waiting ? (
        <p className="text-sm text-muted-foreground">{t('delivery.result.noInvoice')}</p>
      ) : null}
      {changed.length > 0 ? (
        <Alert variant="warning" title={t('delivery.result.adjusted')}>
          <ul className="grid gap-1">
            {changed.map((line) => (
              <li key={line.orderLineId}>
                {t('delivery.result.adjustedLine', {
                  name: line.name,
                  entered: formatters.number(line.entered),
                  recorded: formatters.number(line.recorded),
                  unit: line.unit,
                })}
              </li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {confirmation ? (
        <ul className="grid gap-2" aria-label={t('delivery.result.lines')}>
          {stop.stop.lines.map((line) => {
            const entered = confirmation.payload.lines.find(
              (candidate) => candidate.orderLineId === line.orderLineId,
            );
            const server = stop.delivery?.lines.find(
              (candidate) => candidate.orderLineId === line.orderLineId,
            );
            const delivered = server?.deliveredBase ?? entered?.deliveredBase ?? 0;
            const short = entered?.shortBase ?? 0;
            const refused = entered?.refusedBase ?? 0;
            return (
              <li key={line.orderLineId} className="grid gap-0.5 rounded-lg border p-3">
                <span className="flex items-center gap-2 font-medium">
                  {line.isFree ? <Gift aria-hidden="true" className="size-4" /> : null}
                  {line.productName}
                </span>
                <span className="text-sm text-muted-foreground">
                  {t('delivery.result.lineSummary', {
                    delivered: formatters.number(delivered),
                    short: formatters.number(short),
                    refused: formatters.number(refused),
                    unit: line.baseUnit,
                  })}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {confirmation?.payload.receivedBy ? (
        <p className="text-sm text-muted-foreground">
          {t('delivery.result.receivedBy', { name: confirmation.payload.receivedBy })}
        </p>
      ) : null}
    </section>
  );
}

function Records({ stop }: { stop: StopView }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const returns = returnsOf(stop);
  const collections = collectionsOf(stop);
  if (returns.length === 0 && collections.length === 0) return null;
  const nameOf = (orderLineId: string) =>
    stop.stop.lines.find((line) => line.orderLineId === orderLineId)?.productName ?? '';
  return (
    <section className="grid gap-3" aria-label={t('delivery.records.title')}>
      <h2 className="text-lg font-semibold">{t('delivery.records.title')}</h2>
      <ul className="grid gap-2">
        {returns.map((record) => (
          <li
            key={record.key}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <span>
              {record.payload.lines
                .map((line) =>
                  t('delivery.records.returnLine', {
                    name: nameOf(line.orderLineId),
                    quantity: formatters.number(line.quantityBase),
                    condition: t(`delivery.return.conditions.${line.condition}`),
                  }),
                )
                .join(', ')}
            </span>
            {record.waiting ? <WaitingChip /> : null}
          </li>
        ))}
        {collections.map((record) => (
          <li
            key={record.key}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3"
          >
            <span>
              {t('delivery.records.collection', {
                amount: formatters.money(
                  record.payload.amount.amountMinor,
                  record.payload.amount.currency,
                ),
                method: t(`delivery.collect.methods.${record.payload.method}`),
              })}
              {record.payload.reference ? (
                <span dir="ltr"> #{record.payload.reference}</span>
              ) : null}
            </span>
            {record.waiting ? <WaitingChip /> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** FE-6.02: one stop. Every button queues an action locally, so it works the same offline. */
export function StopPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const { status: session } = useSession();
  const online = useOnline();
  const { trips, ready } = useTrips();
  const { allowed: canCollect = false } = usePermission('payments.collect');
  const runtime = getDeliveryRuntime();
  const [dialog, setDialog] = useState<'fail' | 'return' | 'collect' | null>(null);
  const [busy, setBusy] = useState(false);

  const stop = findStop(trips, id);
  const needsDelivery =
    stop !== undefined &&
    isResolved(stop.status) &&
    stop.queued.length === 0 &&
    stop.delivery === null;
  useEffect(() => {
    // Resolved earlier (or on another phone) and never loaded here: fetch what the server settled.
    if (!needsDelivery || !online || session !== 'authenticated') return;
    void getDelivery(id)
      .then((response) => runtime.store.putDelivery(response.data))
      .catch(() => undefined);
  }, [needsDelivery, online, session, id, runtime]);

  if (!ready) return <PageSkeleton />;
  const back = (
    <Button asChild variant="ghost" size="touch" className="justify-self-start">
      <Link to="/delivery">
        <ArrowLeft aria-hidden="true" className="rtl:rotate-180" />
        {t('delivery.stop.back')}
      </Link>
    </Button>
  );
  if (!stop) {
    return (
      <div className="grid gap-4">
        {back}
        <EmptyState
          title={t('delivery.stop.notFound')}
          description={t('delivery.stop.notFoundBody')}
        />
      </div>
    );
  }

  const resolved = isResolved(stop.status);
  const pendingAction = stop.queued.some(
    (action) => action.type === 'CONFIRM' || action.type === 'FAIL',
  );

  const queue = async (action: Parameters<typeof runtime.enqueue>[0]) => {
    setBusy(true);
    try {
      await runtime.enqueue(action);
      setDialog(null);
      notifySuccess(online ? t('delivery.saved') : t('delivery.savedOffline'));
    } catch {
      notifyError(t('delivery.saveFailed'));
    } finally {
      setBusy(false);
    }
  };
  const base = { stopId: stop.id, tripId: stop.tripId } as const;

  const delivered = deliveredByLine(stop);
  const returned = returnedByLine(stop);
  const returnOptions: ReturnOption[] = stop.stop.lines
    .map((line) => ({
      orderLineId: line.orderLineId,
      name: line.productName,
      unit: line.baseUnit,
      max: (delivered.get(line.orderLineId) ?? 0) - (returned.get(line.orderLineId) ?? 0),
    }))
    .filter((option) => option.max > 0);
  const canReturn = resolved && stop.status !== 'FAILED' && returnOptions.length > 0;
  const currency = stop.delivery?.currency ?? stop.invoice?.amount.currency;

  return (
    <div className="grid gap-6">
      {back}
      <StopHeader stop={stop} />

      {!resolved && !pendingAction ? (
        <>
          <ConfirmForm
            lines={stop.stop.lines}
            submitting={busy}
            onSubmit={(payload: ConfirmPayload) =>
              void queue({ type: 'CONFIRM', ...base, payload })
            }
          />
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="h-14 border-destructive text-base text-destructive"
            onClick={() => setDialog('fail')}
          >
            <PackageX aria-hidden="true" className="size-5" />
            {t('delivery.fail.open')}
          </Button>
        </>
      ) : (
        <ResultSummary stop={stop} />
      )}

      <Records stop={stop} />

      <section className="grid gap-3" aria-label={t('delivery.more.title')}>
        {canReturn ? (
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="h-14 text-base"
            onClick={() => setDialog('return')}
          >
            <Undo2 aria-hidden="true" className="size-5" />
            {t('delivery.return.open')}
          </Button>
        ) : null}
        {canCollect ? (
          <Button
            type="button"
            variant="outline"
            size="touch"
            className="h-14 text-base"
            onClick={() => setDialog('collect')}
          >
            <Banknote aria-hidden="true" className="size-5" />
            {t('delivery.collect.open')}
          </Button>
        ) : null}
      </section>

      {stop.queued.length > 0 && !online ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          {t('delivery.stop.offlineNote')}
        </p>
      ) : null}

      {dialog === 'fail' ? (
        <FailDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          submitting={busy}
          onSubmit={(payload: FailPayload) => void queue({ type: 'FAIL', ...base, payload })}
        />
      ) : null}
      {dialog === 'return' ? (
        <ReturnDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          options={returnOptions}
          submitting={busy}
          onSubmit={(payload: ReturnPayload) => void queue({ type: 'RETURN', ...base, payload })}
        />
      ) : null}
      {dialog === 'collect' ? (
        <CollectDialog
          open
          onOpenChange={(open) => !open && setDialog(null)}
          retailerId={stop.stop.retailer.id}
          currency={currency}
          submitting={busy}
          onSubmit={(payload: CollectPayload) => void queue({ type: 'COLLECT', ...base, payload })}
        />
      ) : null}
    </div>
  );
}
