import {
  ApiError,
  useGetPortalStatement,
  type RetailerStatement,
  type StatementEntry,
} from '@distributor/api-client';
import { Alert, Card, CardContent, EmptyState, Field, Input, PageSkeleton } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The statement with a date range in the URL (the server defaults to the last 30 days). */
export function StatementPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const from = DATE.test(params.get('from') ?? '') ? (params.get('from') ?? '') : '';
  const to = DATE.test(params.get('to') ?? '') ? (params.get('to') ?? '') : '';
  const rangeInvalid = from !== '' && to !== '' && from > to;
  const query = useGetPortalStatement(
    { ...(from ? { from } : {}), ...(to ? { to } : {}) },
    { query: { retry: false, enabled: !rangeInvalid, select: (response) => response.data } },
  );

  const setDate = (name: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.statement.title')}</h1>
      <form className="grid grid-cols-2 gap-3" onSubmit={(event) => event.preventDefault()}>
        <Field label={t('portal.statement.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              className="h-11"
              max={to || undefined}
              value={from === '' ? (query.data?.from ?? '') : from}
              onChange={(event) => setDate('from', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('portal.statement.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              className="h-11"
              min={from || undefined}
              value={to === '' ? (query.data?.to ?? '') : to}
              onChange={(event) => setDate('to', event.target.value)}
            />
          )}
        </Field>
      </form>
      {rangeInvalid ? (
        <Alert variant="destructive">{t('portal.statement.rangeInvalid')}</Alert>
      ) : null}
      {rangeInvalid ? null : query.isPending ? (
        query.fetchStatus === 'paused' ? (
          <OfflineState onRetry={() => void query.refetch()} />
        ) : (
          <PageSkeleton rows={4} />
        )
      ) : query.isError ? (
        query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState title={t('portal.account.hiddenTitle')} />
        ) : (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : (
        <Statement statement={query.data} />
      )}
    </div>
  );
}

function Statement({ statement }: { statement: RetailerStatement }) {
  const { t } = useTranslation();
  const display = useDisplay();
  return (
    <>
      <Card>
        <CardContent className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 p-4 text-sm">
          <span className="text-muted-foreground">{t('portal.statement.opening')}</span>
          <span className="font-medium">{display.money(statement.opening)}</span>
          <span className="text-muted-foreground">{t('portal.statement.closing')}</span>
          <span className="text-base font-semibold">{display.money(statement.closing)}</span>
        </CardContent>
      </Card>
      {statement.entries.length === 0 ? (
        <EmptyState title={t('portal.statement.empty')} />
      ) : (
        <ul className="grid gap-2">
          {statement.entries.map((entry) => (
            <li key={entry.entryId}>
              <EntryRow entry={entry} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function EntryRow({ entry }: { entry: StatementEntry }) {
  const { t } = useTranslation();
  const display = useDisplay();
  return (
    <Card>
      <CardContent className="grid gap-1 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="font-medium">{t(`portal.statement.type.${entry.type}`)}</span>
          <span className="font-semibold">{display.money(entry.amount)}</span>
        </div>
        <div className="flex items-start justify-between gap-2 text-sm text-muted-foreground">
          <span>
            {display.day(entry.effectiveDate)}
            {entry.documentNo ? (
              <>
                {' · '}
                <span dir="ltr">{entry.documentNo}</span>
              </>
            ) : null}
          </span>
          <span>
            {t('portal.statement.running', { amount: display.money(entry.runningBalance) })}
          </span>
        </div>
        {entry.reason ? <p className="text-sm">{entry.reason}</p> : null}
      </CardContent>
    </Card>
  );
}
