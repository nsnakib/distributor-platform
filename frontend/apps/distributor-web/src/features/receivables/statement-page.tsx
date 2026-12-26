import {
  useGetRetailerStatement,
  type RetailerStatement,
  type StatementEntry,
} from '@distributor/api-client';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageSkeleton,
  useErrorMessage,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useParams, useSearchParams } from 'react-router';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { addDays, isIsoDate, todayIn } from '../../lib/dates';

/** FE-7.01: one retailer's statement for a date range (the range lives in the URL). */
export function RetailerStatementPage() {
  const { retailerId = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const today = todayIn(me.data?.tenant.timeZone);
  const fromParam = params.get('from') ?? '';
  const toParam = params.get('to') ?? '';
  const from = isIsoDate(fromParam) ? fromParam : addDays(today, -30);
  const to = isIsoDate(toParam) ? toParam : today;
  const rangeValid = from <= to;

  const setRange = (name: 'from' | 'to', value: string) => {
    const next = new URLSearchParams(params);
    // Both ends are written so a shared link shows exactly the statement that was read.
    next.set('from', name === 'from' ? value : from);
    next.set('to', name === 'to' ? value : to);
    if (value === '') next.delete(name);
    setParams(next, { replace: true });
  };

  const statement = useGetRetailerStatement<RetailerStatement>(
    retailerId,
    { from, to },
    { query: { enabled: rangeValid && me.isSuccess, select: (response) => response.data } },
  );
  const money = (value: { amountMinor: number; currency: string }) => (
    <span dir="ltr">{formatters.money(value.amountMinor, value.currency)}</span>
  );

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/receivables/balances">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('receivables.back')}
      </Link>
    </Button>
  );

  const columns: DataTableColumn<StatementEntry>[] = [
    {
      id: 'date',
      header: t('receivables.statement.date'),
      primary: true,
      cell: (entry) => formatters.date(entry.effectiveDate),
    },
    {
      id: 'type',
      header: t('receivables.ledger.type'),
      cell: (entry) => (
        <Badge
          variant={
            entry.type === 'PAYMENT' || entry.type === 'CREDIT_NOTE' ? 'success' : 'secondary'
          }
        >
          {t(`receivables.entryType.${entry.type}`)}
        </Badge>
      ),
    },
    {
      id: 'document',
      header: t('receivables.ledger.document'),
      hideOnCard: true,
      cell: (entry) => <span dir="ltr">{entry.documentNo ?? '—'}</span>,
    },
    {
      id: 'reason',
      header: t('receivables.ledger.reason'),
      hideOnCard: true,
      cell: (entry) => entry.reason ?? '—',
    },
    {
      id: 'amount',
      header: t('receivables.ledger.amount'),
      className: 'text-end',
      cell: (entry) => <span className="font-medium">{money(entry.amount)}</span>,
    },
    {
      id: 'running',
      header: t('receivables.statement.running'),
      className: 'text-end',
      cell: (entry) => money(entry.runningBalance),
    },
  ];

  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={
          statement.data
            ? t('receivables.statement.titleFor', { name: statement.data.retailerName })
            : t('receivables.statement.title')
        }
        description={t('receivables.statement.description')}
        actions={
          <Button asChild variant="outline">
            <Link to={`/receivables/balances/${retailerId}`}>
              {t('receivables.statement.ledger')}
            </Link>
          </Button>
        }
      />
      <form
        className="flex flex-wrap items-end gap-3"
        aria-label={t('receivables.statement.range')}
        onSubmit={(event) => event.preventDefault()}
      >
        <Field label={t('receivables.statement.from')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={from}
              max={to}
              onChange={(event) => setRange('from', event.target.value)}
            />
          )}
        </Field>
        <Field label={t('receivables.statement.to')}>
          {(control) => (
            <Input
              {...control}
              type="date"
              dir="ltr"
              value={to}
              min={from}
              onChange={(event) => setRange('to', event.target.value)}
            />
          )}
        </Field>
      </form>
      {!rangeValid ? (
        <Alert variant="destructive">{t('receivables.statement.badRange')}</Alert>
      ) : null}
      {rangeValid && (statement.isPending || me.isPending) ? <PageSkeleton /> : null}
      {rangeValid && statement.isError ? (
        <ErrorState
          message={describe(statement.error)}
          requestId={statement.error.requestId}
          onRetry={statement.error.status === 404 ? undefined : () => void statement.refetch()}
        />
      ) : null}
      {rangeValid && statement.isSuccess ? (
        <>
          <Card>
            <CardHeader>
              <CardTitle>{t('receivables.statement.summary')}</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-4 sm:grid-cols-3">
                <div className="grid gap-0.5">
                  <dt className="text-sm text-muted-foreground">
                    {t('receivables.statement.opening')}
                  </dt>
                  <dd className="text-lg font-semibold">{money(statement.data.opening)}</dd>
                </div>
                <div className="grid gap-0.5">
                  <dt className="text-sm text-muted-foreground">
                    {t('receivables.statement.movement')}
                  </dt>
                  <dd className="text-lg font-semibold">
                    {money({
                      amountMinor:
                        statement.data.closing.amountMinor - statement.data.opening.amountMinor,
                      currency: statement.data.closing.currency,
                    })}
                  </dd>
                </div>
                <div className="grid gap-0.5">
                  <dt className="text-sm text-muted-foreground">
                    {t('receivables.statement.closing')}
                  </dt>
                  <dd className="text-lg font-semibold">{money(statement.data.closing)}</dd>
                </div>
              </dl>
            </CardContent>
          </Card>
          <DataTable
            caption={t('receivables.statement.entries')}
            columns={columns}
            rows={statement.data.entries}
            getRowId={(entry) => entry.entryId}
            getRowLabel={(entry) => entry.documentNo ?? t(`receivables.entryType.${entry.type}`)}
            empty={<EmptyState title={t('receivables.statement.empty')} />}
          />
        </>
      ) : null}
    </div>
  );
}
