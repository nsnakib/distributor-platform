import {
  downloadImportErrorReport,
  invalidateApiPath,
  useCancelImport,
  useDownloadImportErrorReport,
  useGetImport,
  type ImportJob,
} from '@distributor/api-client';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ConfirmDialog,
  ErrorState,
  notifySuccess,
  PageSkeleton,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { parseErrorReport } from '../../lib/csv';
import { ImportStatusBadge } from './import-status-badge';
import { isActiveImport, pollDelay, saveFile } from './import-types';

/** The first rows of the report are shown here; the full CSV is downloadable. */
export const REPORT_PREVIEW_ROWS = 20;

function ErrorReport({ job }: { job: ImportJob }) {
  const { t, i18n } = useTranslation();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const [downloading, setDownloading] = useState(false);
  const report = useDownloadImportErrorReport(job.id, {
    query: { select: (response) => String(response.data), staleTime: Infinity },
  });
  const rows = report.data ? parseErrorReport(report.data) : [];

  const download = async () => {
    setDownloading(true);
    try {
      saveFile(
        report.data ?? String((await downloadImportErrorReport(job.id)).data),
        `import-${job.id}-errors.csv`,
      );
    } catch (problem) {
      handleProblem(problem);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('imports.report.title')}</CardTitle>
        <CardDescription>
          {t('imports.report.description', { count: job.rowsFailed })}
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <div>
          <Button variant="outline" loading={downloading} onClick={() => void download()}>
            <Download aria-hidden="true" />
            {t('imports.report.download')}
          </Button>
        </div>
        {report.isPending ? <PageSkeleton rows={3} /> : null}
        {report.isError ? (
          <ErrorState
            message={describe(report.error)}
            requestId={report.error.requestId}
            onRetry={() => void report.refetch()}
          />
        ) : null}
        {report.isSuccess && rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('imports.report.empty')}</p>
        ) : null}
        {rows.length > 0 ? (
          <>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <caption className="sr-only">{t('imports.report.title')}</caption>
                <thead className="bg-muted/50 text-start">
                  <tr>
                    {(['row', 'column', 'code', 'message'] as const).map((name) => (
                      <th key={name} scope="col" className="px-3 py-2 text-start font-medium">
                        {t(`imports.report.${name}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, REPORT_PREVIEW_ROWS).map((row, index) => (
                    <tr key={`${row.row}-${row.column}-${index}`} className="border-t">
                      <td className="px-3 py-2" dir="ltr">
                        {row.row}
                      </td>
                      <td className="px-3 py-2">{row.column}</td>
                      <td className="px-3 py-2">
                        <code>{row.code}</code>
                        {i18n.exists(`imports.report.codeHelp.${row.code}`) ? (
                          <span className="block text-xs text-muted-foreground">
                            {t(`imports.report.codeHelp.${row.code}`)}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">{row.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-sm text-muted-foreground">
              {rows.length > REPORT_PREVIEW_ROWS
                ? t('imports.report.showing', { shown: REPORT_PREVIEW_ROWS, total: rows.length })
                : t('imports.report.showingAll', { count: rows.length })}
            </p>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** DW-MD-14: one import job; polls until it finishes (1 s, 2 s, 5 s, then every 5 s). */
export function ImportDetailPage({
  backTo = '/master/imports',
  backLabelKey = 'imports.back',
}: {
  /** Where "back" leads; the opening-balances screen reuses this page with its own list. */
  backTo?: string;
  backLabelKey?: string;
}) {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const handleProblem = useProblemHandler();
  const queryClient = useQueryClient();
  const cancel = useCancelImport();
  const [confirmCancel, setConfirmCancel] = useState(false);
  const job = useGetImport<ImportJob>(id, {
    query: {
      select: (response) => response.data,
      refetchInterval: (query) => {
        const status = query.state.data?.data.status;
        if (query.state.status === 'error' || !status || !isActiveImport(status)) return false;
        return pollDelay(query.state.dataUpdateCount);
      },
      refetchIntervalInBackground: false,
    },
  });

  const back = (
    <Button asChild variant="ghost" size="sm">
      <Link to={backTo}>
        <ArrowLeft className="rtl:rotate-180" aria-hidden="true" />
        {t(backLabelKey)}
      </Link>
    </Button>
  );
  if (job.isPending) return <PageSkeleton />;
  if (job.isError) {
    return (
      <div className="grid gap-4">
        {back}
        <ErrorState
          message={describe(job.error)}
          requestId={job.error.requestId}
          onRetry={job.error.status === 404 ? undefined : () => void job.refetch()}
        />
      </div>
    );
  }

  const data = job.data;
  const active = isActiveImport(data.status);
  const percent =
    data.rowsTotal > 0 ? Math.min(100, Math.round((data.rowsProcessed / data.rowsTotal) * 100)) : 0;

  const runCancel = async () => {
    try {
      await cancel.mutateAsync({ id });
      notifySuccess(t('imports.cancelled'));
      await invalidateApiPath(queryClient, '/api/v1/imports');
    } catch (problem) {
      handleProblem(problem);
      // The job may have moved on (409 IMPORT_NOT_CANCELLABLE): show what it is now.
      await job.refetch();
    } finally {
      setConfirmCancel(false);
    }
  };

  return (
    <div className="grid max-w-3xl gap-6">
      <div>{back}</div>
      <PageHeader
        title={data.fileName}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>{t(`imports.types.${data.type}`)}</span>
            <ImportStatusBadge status={data.status} />
            <span>{t('imports.startedAt', { date: formatters.dateTime(data.createdAt) })}</span>
          </span>
        }
        actions={
          active ? (
            <Button variant="outline" onClick={() => setConfirmCancel(true)}>
              {t('imports.cancel')}
            </Button>
          ) : null
        }
      />

      <Card>
        <CardContent className="grid gap-4 pt-6">
          {/* Live region: screen readers hear the status change without moving focus. */}
          <div role="status" aria-live="polite" className="grid gap-2">
            <p className="font-medium">{t(`imports.statusText.${data.status}`)}</p>
            {active ? (
              <>
                <div
                  role="progressbar"
                  aria-label={t('imports.progress')}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percent}
                  className="h-2 overflow-hidden rounded-full bg-muted"
                >
                  <div
                    className="h-full bg-primary transition-all"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <p className="text-sm text-muted-foreground">
                  {t('imports.progressText', {
                    processed: data.rowsProcessed,
                    total: data.rowsTotal,
                  })}
                </p>
              </>
            ) : null}
          </div>
          <dl className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <dt className="text-muted-foreground">{t('imports.rowsTotal')}</dt>
              <dd className="text-lg font-semibold">{formatters.number(data.rowsTotal)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('imports.rowsProcessed')}</dt>
              <dd className="text-lg font-semibold">{formatters.number(data.rowsProcessed)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">{t('imports.rowsFailed')}</dt>
              <dd className="text-lg font-semibold">{formatters.number(data.rowsFailed)}</dd>
            </div>
          </dl>
          {data.status === 'FAILED' ? (
            <Alert variant="destructive" title={t('imports.failedTitle')}>
              {t('imports.failedBody')}
            </Alert>
          ) : null}
          {data.status === 'COMPLETED' ? (
            <Alert variant="success">{t('imports.completedBody', { count: data.rowsTotal })}</Alert>
          ) : null}
          {data.status === 'CANCELLED' ? (
            <Alert variant="info">{t('imports.cancelledBody')}</Alert>
          ) : null}
          {data.completedAt ? (
            <p className="text-sm text-muted-foreground">
              {t('imports.finishedAt', { date: formatters.dateTime(data.completedAt) })}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {data.status === 'FAILED' ? <ErrorReport job={data} /> : null}

      <ConfirmDialog
        open={confirmCancel}
        onOpenChange={setConfirmCancel}
        destructive
        title={t('imports.cancelTitle')}
        description={t('imports.cancelBody')}
        confirmLabel={t('imports.cancel')}
        loading={cancel.isPending}
        onConfirm={() => void runCancel()}
      />
    </div>
  );
}
