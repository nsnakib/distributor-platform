import {
  invalidateApiPath,
  useCompletePickTask,
  useGetPickTask,
  useRecordPick,
  useStartPickTask,
  type PickTask,
  type PickTaskLine,
  type ShortPick,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ErrorState,
  Field,
  Input,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, PackageCheck, Play, ScanBarcode, UserPlus } from 'lucide-react';
import { useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { PageHeader } from '../../layout/page-header';
import { useFormIdempotencyKey } from '../../lib/idempotency-key';
import { PersonName } from '../stock/people';
import { DateTimeText } from '../stock/product-info';
import { useUserNames } from '../stock/use-user-names';
import { AssignDialog } from './assign-dialog';
import { hasCode, lineIdsOf, maxBaseOf } from './fulfilment-errors';
import {
  draftIssue,
  draftOf,
  findLineForCode,
  isDirty,
  recordOf,
  shortLines,
  unrecordedLines,
  type LineDraft,
} from './pick-logic';
import { PickLineCard } from './pick-line-card';
import { PickStatusBadge } from './pick-status-badge';
import { useLineBarcodes } from './use-line-barcodes';

/** Why completing did not go through, with the wording of the screen. */
type CompleteProblem = 'incomplete' | 'nothingPicked' | 'other';

const without = <T,>(set: ReadonlySet<T>, value: T): Set<T> => {
  const next = new Set(set);
  next.delete(value);
  return next;
};

/** What was short, by product name: the API's list of short picks, or the lines themselves. */
interface ShortItem {
  key: string;
  name: string;
  sku: string;
  shortBase: number;
  unit: string;
}

const shortItems = (task: PickTask, shortPicks: readonly ShortPick[] | null): ShortItem[] => {
  if (shortPicks) {
    return shortPicks.map((pick) => {
      const line = task.lines.find((candidate) => candidate.productId === pick.productId);
      return {
        key: pick.discrepancyId,
        name: line?.productName ?? pick.productId,
        sku: line?.sku ?? '',
        shortBase: pick.quantityBase,
        unit: line?.baseUnit ?? '',
      };
    });
  }
  return shortLines(task.lines).map(({ line, shortBase }) => ({
    key: line.id,
    name: line.productName,
    sku: line.sku,
    shortBase,
    unit: line.baseUnit,
  }));
};

/** FE-5.01: the picking screen of one task, made for a tablet in the warehouse. */
export function PickTaskPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const names = useUserNames();
  const { allowed: canPerform = false } = usePermission('picking.perform');
  const { allowed: canAssign = false } = usePermission('picking.assign');
  const { allowed: canReadOrders = false } = usePermission('orders.read');
  const task = useGetPickTask<PickTask>(id, { query: { select: (response) => response.data } });
  const barcodes = useLineBarcodes(task.data?.lines.map((line) => line.productId) ?? []);
  const start = useStartPickTask();
  const record = useRecordPick();
  const complete = useCompletePickTask();
  const startKey = useFormIdempotencyKey();
  const completeKey = useFormIdempotencyKey();
  const inputs = useRef(new Map<string, HTMLInputElement>());

  const [drafts, setDrafts] = useState<Readonly<Record<string, LineDraft>>>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set());
  const [lineErrors, setLineErrors] = useState<Readonly<Record<string, string>>>({});
  const [savingLine, setSavingLine] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ kind: CompleteProblem; message: string } | null>(null);
  const [shortPicks, setShortPicks] = useState<readonly ShortPick[] | null>(null);
  const [scan, setScan] = useState('');
  const [scanned, setScanned] = useState<{ lineId: string | null; code: string } | null>(null);
  const [assigning, setAssigning] = useState(false);

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to="/pick-tasks">
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t('picking.back')}
      </Link>
    </Button>
  );
  if (task.isPending) return <PageSkeleton />;
  if (task.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(task.error)}
          requestId={task.error.requestId}
          onRetry={task.error.status === 404 ? undefined : () => void task.refetch()}
        />
      </div>
    );
  }

  const data = task.data;
  const refresh = async () => {
    await invalidateApiPath(queryClient, '/api/v1/pick-tasks');
    await invalidateApiPath(queryClient, '/api/v1/orders');
  };
  const editable = data.status === 'IN_PROGRESS' && canPerform;
  const draftFor = (line: PickTaskLine): LineDraft => drafts[line.id] ?? draftOf(line);
  const dirtyCount = data.lines.filter((line) => isDirty(line, draftFor(line))).length;
  const unrecorded = unrecordedLines(data.lines);
  const shorts = shortLines(data.lines);

  const runStart = async () => {
    setProblem(null);
    try {
      await start.mutateAsync({
        id: data.id,
        headers: { 'Idempotency-Key': startKey.keyFor('start') },
      });
      startKey.settle();
      await refresh();
      notifySuccess(t('picking.started'));
    } catch (error) {
      startKey.settle(error);
      setProblem({ kind: 'other', message: describe(error) });
      if (hasCode(error, 'PICK_TASK_INVALID_TRANSITION')) await refresh();
    }
  };

  const runRecord = async (line: PickTaskLine) => {
    const draft = draftFor(line);
    if (draftIssue(line, draft) !== null) {
      setTouched((current) => new Set(current).add(line.id));
      return;
    }
    setSavingLine(line.id);
    setLineErrors((current) =>
      Object.fromEntries(Object.entries(current).filter(([key]) => key !== line.id)),
    );
    try {
      await record.mutateAsync({ id: data.id, lineId: line.id, data: recordOf(line, draft) });
      await invalidateApiPath(queryClient, '/api/v1/pick-tasks');
      setDrafts((current) =>
        Object.fromEntries(Object.entries(current).filter(([key]) => key !== line.id)),
      );
      setTouched((current) => without(current, line.id));
      setMissing((current) => without(current, line.id));
    } catch (error) {
      const max = maxBaseOf(error);
      const message =
        hasCode(error, 'PICK_QUANTITY_EXCEEDS_REQUIRED') && max !== undefined
          ? t('picking.errors.exceeds', { max: String(max) })
          : describe(error);
      setLineErrors((current) => ({ ...current, [line.id]: message }));
      if (hasCode(error, 'PICK_TASK_INVALID_TRANSITION')) await refresh();
    } finally {
      setSavingLine(null);
    }
  };

  const runComplete = async () => {
    setProblem(null);
    try {
      const response = await complete.mutateAsync({
        id: data.id,
        headers: { 'Idempotency-Key': completeKey.keyFor('complete') },
      });
      completeKey.settle();
      setShortPicks(response.data.shortPicks);
      setMissing(new Set());
      await refresh();
      notifySuccess(t('picking.completed'));
    } catch (error) {
      completeKey.settle(error);
      if (hasCode(error, 'PICK_LINES_INCOMPLETE')) {
        const ids = lineIdsOf(error);
        const lineIds = ids.length > 0 ? ids : unrecorded.map((line) => line.id);
        setMissing(new Set(lineIds));
        setProblem({ kind: 'incomplete', message: describe(error) });
        const first = lineIds[0];
        if (first) inputs.current.get(first)?.focus();
      } else if (hasCode(error, 'PICK_NOTHING_PICKED')) {
        setProblem({ kind: 'nothingPicked', message: describe(error) });
      } else {
        setProblem({ kind: 'other', message: describe(error) });
        if (hasCode(error, 'PICK_TASK_INVALID_TRANSITION')) await refresh();
      }
    }
  };

  const onScan = (event: FormEvent) => {
    event.preventDefault();
    const code = scan.trim();
    if (code === '') return;
    const line = findLineForCode(data.lines, code, barcodes);
    setScanned({ lineId: line?.id ?? null, code });
    setScan('');
    if (line) inputs.current.get(line.id)?.focus();
  };
  const scannedLine = data.lines.find((line) => line.id === scanned?.lineId);

  const label = data.orderNo;
  const items = shortItems(data, shortPicks);
  return (
    <div className="grid gap-6">
      <div>{back}</div>
      <PageHeader
        title={label}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <PickStatusBadge status={data.status} />
            <span>{data.retailerName}</span>
            <span>{data.routeName}</span>
          </span>
        }
        actions={
          <div className="flex flex-wrap justify-end gap-2">
            {canAssign && (data.status === 'PENDING' || data.status === 'IN_PROGRESS') ? (
              <Button variant="outline" size="touch" onClick={() => setAssigning(true)}>
                <UserPlus aria-hidden="true" />
                {t('picking.assign.action')}
              </Button>
            ) : null}
            {canPerform && data.status === 'PENDING' ? (
              <Button size="touch" loading={start.isPending} onClick={() => void runStart()}>
                <Play aria-hidden="true" />
                {t('picking.start')}
              </Button>
            ) : null}
          </div>
        }
      />

      {data.status === 'CANCELLED' ? (
        <Alert variant="warning" title={t('picking.cancelled.title')}>
          {data.putAwayAt ? (
            <>
              {t('picking.cancelled.putAway')} <DateTimeText value={data.putAwayAt} />
            </>
          ) : (
            t('picking.cancelled.nothingPicked')
          )}
        </Alert>
      ) : null}
      {data.status === 'PENDING' && canPerform ? (
        <Alert variant="info">{t('picking.pendingHint')}</Alert>
      ) : null}
      {problem?.kind === 'incomplete' ? (
        <Alert variant="destructive" title={problem.message}>
          {t('picking.problem.incomplete', { count: missing.size })}
        </Alert>
      ) : null}
      {problem?.kind === 'nothingPicked' ? (
        <Alert variant="destructive" title={problem.message}>
          {t('picking.problem.nothingPicked')}{' '}
          {canReadOrders ? (
            <Link
              to={`/orders/${data.orderId}`}
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              {t('picking.problem.openOrder', { order: label })}
            </Link>
          ) : null}
        </Alert>
      ) : null}
      {problem?.kind === 'other' ? <Alert variant="destructive">{problem.message}</Alert> : null}

      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2 lg:grid-cols-4">
          <Fact label={t('picking.facts.assignee')}>
            {data.assigneeId ? (
              <PersonName userId={data.assigneeId} names={names} />
            ) : (
              t('picking.unassigned')
            )}
          </Fact>
          <Fact label={t('picking.facts.progress')}>
            {t('picking.progress', {
              recorded: String(data.linesRecorded),
              total: String(data.lineCount),
            })}
          </Fact>
          {data.startedAt ? (
            <Fact label={t('picking.facts.startedAt')}>
              <DateTimeText value={data.startedAt} />
            </Fact>
          ) : null}
          {data.completedAt ? (
            <Fact label={t('picking.facts.completedAt')}>
              <DateTimeText value={data.completedAt} />
            </Fact>
          ) : null}
          {canReadOrders ? (
            <Fact label={t('picking.facts.order')}>
              <Link
                to={`/orders/${data.orderId}`}
                className="text-primary underline-offset-4 hover:underline"
              >
                {label}
              </Link>
            </Fact>
          ) : null}
        </CardContent>
      </Card>

      {editable ? (
        <form
          onSubmit={onScan}
          className="grid gap-2"
          role="search"
          aria-label={t('picking.scan.title')}
        >
          <Field label={t('picking.scan.label')} hint={t('picking.scan.hint')}>
            {(control) => (
              <div className="flex gap-2">
                <Input
                  {...control}
                  dir="ltr"
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  className="h-12 text-lg"
                  value={scan}
                  onChange={(event) => setScan(event.target.value)}
                />
                <Button type="submit" variant="outline" size="touch">
                  <ScanBarcode aria-hidden="true" />
                  {t('picking.scan.find')}
                </Button>
              </div>
            )}
          </Field>
          {scanned ? (
            <p
              role="status"
              className={
                scannedLine ? 'text-sm font-medium' : 'text-sm font-medium text-destructive'
              }
            >
              {scannedLine
                ? t('picking.scan.found', { name: scannedLine.productName })
                : t('picking.scan.notFound', { code: scanned.code })}
            </p>
          ) : null}
        </form>
      ) : null}

      <section aria-label={t('picking.lines.title')} className="grid gap-3">
        <h2 className="text-lg font-semibold">{t('picking.lines.title')}</h2>
        <ul className="grid gap-4">
          {data.lines.map((line) => (
            <PickLineCard
              key={line.id}
              line={line}
              draft={draftFor(line)}
              onDraftChange={(draft) => {
                setDrafts((current) => ({ ...current, [line.id]: draft }));
                setScanned(null);
              }}
              editable={editable}
              highlighted={scanned?.lineId === line.id}
              missing={missing.has(line.id)}
              showIssue={touched.has(line.id)}
              saving={savingLine === line.id}
              error={lineErrors[line.id]}
              onRecord={() => void runRecord(line)}
              registerInput={(element) => {
                if (element) inputs.current.set(line.id, element);
                else inputs.current.delete(line.id);
              }}
            />
          ))}
        </ul>
      </section>

      {editable ? (
        <div className="grid gap-3 rounded-xl border p-4">
          {dirtyCount > 0 ? (
            <p className="text-sm font-medium">
              {t('picking.complete.unsaved', { count: dirtyCount })}
            </p>
          ) : unrecorded.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('picking.complete.unrecorded', { count: unrecorded.length })}
            </p>
          ) : null}
          {shorts.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              {t('picking.complete.shorts', { count: shorts.length })}
            </p>
          ) : null}
          <Button
            size="touch"
            className="justify-self-start"
            loading={complete.isPending}
            disabled={dirtyCount > 0 || savingLine !== null}
            onClick={() => void runComplete()}
          >
            <PackageCheck aria-hidden="true" />
            {t('picking.complete.action')}
          </Button>
        </div>
      ) : null}

      {data.status === 'COMPLETED' ? <ShortSummary items={items} /> : null}

      {assigning ? (
        <AssignDialog
          key={data.id}
          task={data}
          open
          onOpenChange={(open) => (open ? undefined : setAssigning(false))}
        />
      ) : null}
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/** The packed task's outcome: what was short and released back to stock. */
function ShortSummary({ items }: { items: ShortItem[] }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('picking.summary.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        {items.length === 0 ? (
          <p className="text-sm">{t('picking.summary.none')}</p>
        ) : (
          <>
            <p className="mb-3 text-sm text-muted-foreground">{t('picking.summary.body')}</p>
            <ul className="grid gap-2">
              {items.map((item) => (
                <li key={item.key} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <span className="font-medium">{item.name}</span>{' '}
                    <span dir="ltr" className="text-muted-foreground">
                      {item.sku}
                    </span>
                  </span>
                  <span dir="ltr" className="tabular-nums">
                    {t('picking.summary.short', {
                      quantity: formatters.number(item.shortBase),
                      unit: item.unit,
                    })}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
