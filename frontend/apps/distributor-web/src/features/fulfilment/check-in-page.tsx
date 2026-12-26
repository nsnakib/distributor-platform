import {
  invalidateApiPath,
  useCheckInTrip,
  useGetTripCheckInSheet,
  type TripCheckIn,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ErrorState,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CircleCheck, ClipboardCheck } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import {
  buildCheckInRequest,
  EMPTY_DRAFT,
  incompleteOf,
  isComplete,
  missingOf,
  openReturns,
  summarize,
  type CheckInDraft,
  type Condition,
  type Decision,
  type Missing,
} from './check-in-logic';
import { CheckInReturnCard } from './check-in-returns';
import { CheckInTable, VarianceText } from './check-in-table';
import { hasCode } from './fulfilment-errors';

const NONE: Missing = { productIds: [], returnIds: [] };

function ResultView({ result }: { result: TripCheckIn }) {
  const { t } = useTranslation();
  const names = new Map(result.expected.map((row) => [row.productId, row.productName]));
  const variances = result.variances ?? [];
  return (
    <div className="grid gap-4">
      <Alert variant="success" title={t('trips.checkIn.doneTitle', { trip: result.tripNo })}>
        {t('trips.checkIn.doneBody')}
      </Alert>
      <Card>
        <CardHeader>
          <CardTitle>{t('trips.checkIn.variancesTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {variances.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('trips.checkIn.noVariances')}</p>
          ) : (
            <ul className="grid gap-2">
              {variances.map((variance) => (
                <li
                  key={variance.discrepancyId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2"
                >
                  <span className="font-medium">
                    {names.get(variance.productId) ?? variance.productId.slice(0, 8)}
                  </span>
                  <VarianceText variance={variance.varianceBase} />
                </li>
              ))}
            </ul>
          )}
          {variances.length > 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t('trips.checkIn.variancesHint')}</p>
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t('trips.checkIn.receiptsTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {result.returns.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('trips.checkIn.noReturns')}</p>
          ) : (
            <ul className="grid gap-4">
              {result.returns.map((ret) => (
                <CheckInReturnCard key={ret.id} ret={ret} draft={EMPTY_DRAFT} highlighted={false} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * FE-6.03: check a returned trip in. The manager counts every product (never prefilled), decides
 * every return the driver collected, reviews a summary and confirms. A closed trip shows the
 * recorded counts read only.
 */
export function TripCheckInPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const sheetQuery = useGetTripCheckInSheet<TripCheckIn>(id, {
    query: { select: (response) => response.data },
  });
  const checkIn = useCheckInTrip();
  const idempotency = useFormIdempotencyKey();
  const [draft, setDraft] = useState<CheckInDraft>(EMPTY_DRAFT);
  const [attempted, setAttempted] = useState(false);
  const [serverMissing, setServerMissing] = useState<Missing>(NONE);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [result, setResult] = useState<TripCheckIn | null>(null);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to={`/trips/${id}`}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('trips.checkIn.back')}
      </Link>
    </Button>
  );
  if (sheetQuery.isPending) return <PageSkeleton />;
  if (sheetQuery.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(sheetQuery.error)}
          requestId={sheetQuery.error.requestId}
          onRetry={sheetQuery.error.status === 404 ? undefined : () => void sheetQuery.refetch()}
        />
      </div>
    );
  }

  const sheet = sheetQuery.data;
  const editable = sheet.status === 'RETURNED' && result === null;
  const local = missingOf(sheet, draft);
  const shownMissing: Missing = {
    productIds: [...(attempted ? local.productIds : []), ...serverMissing.productIds],
    returnIds: [...(attempted ? local.returnIds : []), ...serverMissing.returnIds],
  };
  const missingProducts = new Set(shownMissing.productIds);
  const missingReturns = new Set(shownMissing.returnIds);
  const summary = summarize(sheet, draft);
  const open = openReturns(sheet);

  const setCount = (productId: string, text: string) => {
    setDraft((current) => ({ ...current, counts: { ...current.counts, [productId]: text } }));
    setServerMissing((current) => ({
      ...current,
      productIds: current.productIds.filter((value) => value !== productId),
    }));
  };
  const decide = (returnId: string, decision: Decision) => {
    setDraft((current) => ({
      ...current,
      decisions: { ...current.decisions, [returnId]: decision },
    }));
    setServerMissing((current) => ({
      ...current,
      returnIds: current.returnIds.filter((value) => value !== returnId),
    }));
  };
  const setCondition = (lineId: string, condition: Condition) =>
    setDraft((current) => ({
      ...current,
      conditions: { ...current.conditions, [lineId]: condition },
    }));

  const review = () => {
    setAttempted(true);
    setProblem(null);
    if (isComplete(local)) setConfirming(true);
  };

  const submit = async () => {
    const body = buildCheckInRequest(sheet, draft);
    setProblem(null);
    try {
      const response = await checkIn.mutateAsync({
        id: sheet.tripId,
        data: body,
        headers: { 'Idempotency-Key': idempotency.keyFor(JSON.stringify(body)) },
      });
      idempotency.settle();
      setConfirming(false);
      setResult(response.data);
      await Promise.all(
        [
          '/api/v1/delivery-trips',
          '/api/v1/deliveries',
          '/api/v1/returns',
          '/api/v1/orders',
          '/api/v1/stock',
          '/api/v1/receivables',
        ].map((path) => invalidateApiPath(queryClient, path)),
      );
      notifySuccess(t('trips.checkIn.done'));
    } catch (error) {
      idempotency.settle(error);
      const incomplete = incompleteOf(error);
      if (incomplete) {
        // Something changed since the sheet was loaded (a new return, a product): show what is left.
        setServerMissing(incomplete);
        setConfirming(false);
        setProblem(describe(error));
        void sheetQuery.refetch();
      } else {
        setProblem(describe(error));
        if (hasCode(error, 'TRIP_INVALID_TRANSITION')) {
          setConfirming(false);
          void sheetQuery.refetch();
        }
      }
    }
  };

  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={t('trips.checkIn.title', { trip: sheet.tripNo })}
        description={
          result || sheet.status === 'CLOSED'
            ? t('trips.checkIn.descriptionClosed')
            : t('trips.checkIn.description')
        }
      />

      {result ? <ResultView result={result} /> : null}

      {!result && sheet.status !== 'RETURNED' && sheet.status !== 'CLOSED' ? (
        <Alert variant="warning">
          {sheet.status === 'DISPATCHED'
            ? t('trips.checkIn.notBackYet')
            : t('trips.checkIn.notAvailable')}
        </Alert>
      ) : null}
      {problem && !confirming ? <Alert variant="destructive">{problem}</Alert> : null}

      {!result && (sheet.status === 'RETURNED' || sheet.status === 'CLOSED') ? (
        <>
          <section aria-label={t('trips.checkIn.expectedTitle')} className="grid gap-3">
            <h2 className="text-lg font-semibold">{t('trips.checkIn.expectedTitle')}</h2>
            {sheet.expected.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('trips.checkIn.nothingExpected')}</p>
            ) : (
              <>
                {editable ? (
                  <p className="text-sm text-muted-foreground">{t('trips.checkIn.countHint')}</p>
                ) : null}
                <CheckInTable
                  rows={sheet.expected}
                  counts={draft.counts}
                  missing={missingProducts}
                  {...(editable ? { onChange: setCount } : {})}
                />
              </>
            )}
          </section>

          <section aria-label={t('trips.checkIn.returnsTitle')} className="grid gap-3">
            <h2 className="text-lg font-semibold">{t('trips.checkIn.returnsTitle')}</h2>
            {sheet.returns.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('trips.checkIn.noReturns')}</p>
            ) : (
              <ul className="grid gap-4">
                {sheet.returns.map((ret) => (
                  <CheckInReturnCard
                    key={ret.id}
                    ret={ret}
                    draft={draft}
                    highlighted={missingReturns.has(ret.id)}
                    {...(editable
                      ? {
                          onDecide: (decision: Decision) => decide(ret.id, decision),
                          onCondition: setCondition,
                        }
                      : {})}
                  />
                ))}
              </ul>
            )}
          </section>

          {editable ? (
            <div className="sticky bottom-0 grid gap-3 border-t bg-background py-4">
              {attempted && !isComplete(local) ? (
                <Alert variant="destructive">{t('trips.checkIn.incomplete')}</Alert>
              ) : null}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm" aria-live="polite">
                  {t('trips.checkIn.summary', { ...summary })}
                </p>
                <Button size="lg" onClick={review}>
                  <ClipboardCheck aria-hidden="true" />
                  {t('trips.checkIn.review')}
                </Button>
              </div>
            </div>
          ) : sheet.status === 'CLOSED' ? (
            <Badge variant="success" className="w-fit">
              <CircleCheck aria-hidden="true" />
              {t('trips.status.CLOSED')}
            </Badge>
          ) : null}
        </>
      ) : null}

      <Dialog
        open={confirming}
        onOpenChange={(next) => (checkIn.isPending ? undefined : setConfirming(next))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('trips.checkIn.confirmTitle', { trip: sheet.tripNo })}</DialogTitle>
            <DialogDescription>{t('trips.checkIn.confirmBody')}</DialogDescription>
          </DialogHeader>
          <p className="rounded-md border p-3 text-sm font-medium">
            {t('trips.checkIn.summary', { ...summary })}
          </p>
          {summary.differing > 0 ? (
            <Alert variant="warning">{t('trips.checkIn.confirmVariance')}</Alert>
          ) : null}
          {open.length > 0 && summary.rejected > 0 ? (
            <Alert variant="info">{t('trips.checkIn.confirmRejected')}</Alert>
          ) : null}
          {problem ? <Alert variant="destructive">{problem}</Alert> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              {t('trips.checkIn.keepEditing')}
            </Button>
            <Button loading={checkIn.isPending} onClick={() => void submit()}>
              {t('trips.checkIn.confirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
