import { createOrder, invalidateApiPath, isApiError } from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  Field,
  Input,
  NativeSelect,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { CloudOff, Save, Send } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { useOnline } from '../../lib/use-online';
import { useWarehouseLookup } from '../master/lookups';
import { DraftLineCard } from './draft-line-card';
import {
  checkDraft,
  keyFor,
  namedLinesOfDraft,
  reduceDraft,
  settleDraft,
  toCreateBody,
  type DraftLine,
  type DraftRetailer,
} from './order-draft';
import { OrderProductSearch } from './order-product-search';
import { RetailerPicker } from './retailer-picker';
import { ShortagePanel } from './shortage-panel';
import { describeShorts, shortLinesOf, type ShortLine } from './stock-shortage';
import { TextArea } from './text-area';
import { useOrderDraft } from './use-order-draft';

/**
 * FE-3.02 and FE-3.03: create an order, mobile first. The half-built order is kept on the device
 * (IndexedDB) after every change. Its Idempotency-Key is made with the draft and sent again on every
 * retry, so a reconnect never creates a second order. Submitting needs a connection.
 */
export function CreateOrderPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const online = useOnline();
  const me = useMe();
  const warehouses = useWarehouseLookup();
  const key = me.data ? `${me.data.tenant.id}:${me.data.id}` : undefined;
  const { draft, restored, saveState, update, replace, flush, discard } = useOrderDraft(key);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; requestId?: string } | null>(null);
  const [shortage, setShortage] = useState<{ shorts: ShortLine[]; reduced: boolean } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  if (!me.data || !draft) return <PageSkeleton />;
  // Every user of this app is staff; the API refuses manual discounts from retailer users anyway.
  const withDiscount = me.data.userType === 'STAFF';
  const check = checkDraft(draft);
  const show = attempted ? check : null;

  const addLine = (line: DraftLine) =>
    update((current) => {
      const same = current.lines.find(
        (entry) => entry.productId === line.productId && entry.unitId === line.unitId,
      );
      if (!same) return { ...current, lines: [...current.lines, line] };
      return {
        ...current,
        lines: current.lines.map((entry) =>
          entry === same
            ? { ...entry, quantity: String((Number(entry.quantity) || 0) + 1) }
            : entry,
        ),
      };
    });
  const changeLine = (uid: string, patch: Partial<DraftLine>) =>
    update((current) => ({
      ...current,
      lines: current.lines.map((line) => (line.uid === uid ? { ...line, ...patch } : line)),
    }));
  const setRetailer = (retailer: DraftRetailer | null, routeId: string) =>
    update((current) => ({ ...current, retailer, routeId }));

  const send = async (submit: boolean) => {
    setAttempted(true);
    if (!check.ok) return;
    setError(null);
    setShortage(null);
    const body = toCreateBody(draft, { submit, withDiscount });
    // The key (and the body it belongs to) is written to the device before the request leaves, so a
    // reload while the request is in flight still retries with the same key.
    const keyed = keyFor(draft, body);
    setBusy(true);
    await flush(keyed);
    try {
      const response = await createOrder(body, { 'Idempotency-Key': keyed.idempotencyKey });
      await discard();
      await invalidateApiPath(queryClient, '/api/v1/orders');
      notifySuccess(submit ? t('orders.create.submitted') : t('orders.create.savedDraft'));
      void navigate(`/orders/${response.data.id}`, {
        state: { warnings: response.data.warnings },
      });
    } catch (problem) {
      replace(settleDraft(keyed, problem));
      const shorts = shortLinesOf(problem);
      if (shorts.length > 0) setShortage({ shorts, reduced: false });
      else {
        const requestId = isApiError(problem) ? problem.requestId : undefined;
        setError({ message: describe(problem), ...(requestId ? { requestId } : {}) });
      }
    } finally {
      setBusy(false);
    }
  };

  const reduced = shortage ? reduceDraft(draft, shortage.shorts) : null;
  const reduceNow = () => {
    if (!shortage || !reduced) return;
    replace(reduced.draft);
    setShortage({ ...shortage, reduced: true });
  };
  const views = shortage ? describeShorts(namedLinesOfDraft(draft), shortage.shorts) : [];
  const warehouseOptions = warehouses.items.filter((warehouse) => warehouse.status === 'ACTIVE');

  return (
    <div className="mx-auto grid max-w-2xl gap-4">
      <PageHeader title={t('orders.create.title')} description={t('orders.create.description')} />

      {restored ? (
        <Alert variant="info" title={t('orders.create.restoredTitle')}>
          {t('orders.create.restoredBody')}{' '}
          <Button variant="link" className="h-auto p-0" onClick={() => setConfirmReset(true)}>
            {t('orders.create.startOver')}
          </Button>
        </Alert>
      ) : null}
      {!online ? (
        <Alert variant="warning" title={t('orders.create.offlineTitle')}>
          <span className="inline-flex items-center gap-2">
            <CloudOff className="size-4" aria-hidden="true" />
            {t('orders.create.offlineSubmit')}
          </span>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.create.retailerSection')}</CardTitle>
        </CardHeader>
        <CardContent>
          <RetailerPicker
            routeId={draft.routeId}
            retailer={draft.retailer}
            onRouteChange={(routeId) => update((current) => ({ ...current, routeId }))}
            onChange={setRetailer}
            error={show?.retailer ? t('orders.create.retailerRequired') : undefined}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.lines.title')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <OrderProductSearch onAdd={addLine} disabled={busy} />
          {draft.lines.length === 0 ? (
            <p
              className={`text-sm ${show?.noLines ? 'font-medium text-destructive' : 'text-muted-foreground'}`}
            >
              {t('orders.create.noLines')}
            </p>
          ) : (
            <ul className="grid gap-3" aria-label={t('orders.lines.title')}>
              {draft.lines.map((line, index) => (
                <DraftLineCard
                  key={line.uid}
                  line={line}
                  problem={show?.lines[index]}
                  withDiscount={withDiscount}
                  disabled={busy}
                  onChange={(patch) => changeLine(line.uid, patch)}
                  onRemove={() =>
                    update((current) => ({
                      ...current,
                      lines: current.lines.filter((entry) => entry.uid !== line.uid),
                    }))
                  }
                />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('orders.create.details')}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          {warehouseOptions.length > 1 ? (
            <Field label={t('orders.detail.warehouse')} hint={t('orders.create.warehouseHint')}>
              {(control) => (
                <NativeSelect
                  {...control}
                  value={draft.warehouseId}
                  disabled={busy}
                  onChange={(event) =>
                    update((current) => ({ ...current, warehouseId: event.target.value }))
                  }
                >
                  <option value="">{t('orders.create.routeDefault')}</option>
                  {warehouseOptions.map((warehouse) => (
                    <option key={warehouse.id} value={warehouse.id}>
                      {warehouse.name}
                    </option>
                  ))}
                </NativeSelect>
              )}
            </Field>
          ) : null}
          <Field label={t('orders.create.requestedDate')}>
            {(control) => (
              <Input
                {...control}
                type="date"
                dir="ltr"
                value={draft.requestedDeliveryDate}
                disabled={busy}
                onChange={(event) =>
                  update((current) => ({ ...current, requestedDeliveryDate: event.target.value }))
                }
              />
            )}
          </Field>
          <Field label={t('orders.create.note')}>
            {(control) => (
              <TextArea
                {...control}
                maxLength={500}
                value={draft.note}
                disabled={busy}
                onChange={(event) =>
                  update((current) => ({ ...current, note: event.target.value }))
                }
              />
            )}
          </Field>
        </CardContent>
      </Card>

      {shortage ? (
        <ShortagePanel
          views={views}
          canReduce={(reduced?.draft.lines.length ?? 0) > 0}
          reduced={shortage.reduced}
          busy={busy}
          onReduce={reduceNow}
          onRetry={() => void send(true)}
          retryLabel={t('orders.shortage.retrySubmit')}
          retryDisabled={!online}
        />
      ) : null}
      {error ? (
        <Alert variant="destructive">
          {error.message}
          {error.requestId ? (
            <span className="block text-xs">
              {t('states.error.requestId', { id: error.requestId })}
            </span>
          ) : null}
        </Alert>
      ) : null}

      <div className="grid gap-2 sm:grid-cols-2">
        <Button
          variant="outline"
          size="lg"
          disabled={busy || !online}
          onClick={() => void send(false)}
        >
          <Save aria-hidden="true" />
          {t('orders.create.saveDraft')}
        </Button>
        <Button size="lg" loading={busy} disabled={!online} onClick={() => void send(true)}>
          <Send aria-hidden="true" />
          {t('orders.create.submit')}
        </Button>
      </div>
      <p role="status" className="text-center text-xs text-muted-foreground">
        {t(`orders.create.save.${saveState}`)}
      </p>

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        destructive
        title={t('orders.create.startOverTitle')}
        description={t('orders.create.startOverBody')}
        confirmLabel={t('orders.create.startOver')}
        onConfirm={() => {
          void discard();
          setShortage(null);
          setError(null);
          setAttempted(false);
          setConfirmReset(false);
        }}
      />
    </div>
  );
}
