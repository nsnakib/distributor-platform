import {
  downloadImportTemplate,
  ImportTypeSlug,
  invalidateApiPath,
  isApiError,
  useCreateImport,
  useListImportsInfinite,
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
  DataTable,
  EmptyState,
  Field,
  Input,
  useErrorMessage,
  useProblemHandler,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { ImportStatusBadge } from '../master/import-status-badge';
import { ImportDetailPage } from '../master/import-detail-page';
import { saveFile } from '../master/import-types';

const SLUG = ImportTypeSlug['opening-balances'];

/** The job screen of the generic imports, with "back" leading to this section. */
export function OpeningBalancesImportDetailPage() {
  return (
    <ImportDetailPage
      backTo="/receivables/opening-balances"
      backLabelKey="receivables.opening.back"
    />
  );
}

/**
 * FE-3.05: import the opening balances of retailers from a CSV (`imports.opening-balances`).
 * Like every import it is all or nothing. The API refuses the upload after the go-live date
 * (`OPENING_IMPORT_AFTER_GO_LIVE`) and reports retailers that already have an opening balance per
 * row (`OPENING_IMPORT_ALREADY_APPLIED`) in the error report of the job.
 */
export function OpeningBalancesPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const formatters = useFormatters();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useCreateImport();
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [downloading, setDownloading] = useState(false);
  const history = useListImportsInfinite(
    { type: 'OPENING_BALANCES', limit: 25 },
    { query: pageOptions },
  );
  const rows = flattenPages(history.data);

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const response = await downloadImportTemplate(SLUG);
      saveFile(String(response.data), 'opening-balances-template.csv');
    } catch (problem) {
      handleProblem(problem);
    } finally {
      setDownloading(false);
    }
  };

  const upload = async () => {
    if (!file) return;
    setError(null);
    try {
      // One new Idempotency-Key per attempt: a second click is a new upload.
      const response = await create.mutateAsync({
        type: SLUG,
        data: { file },
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      await invalidateApiPath(queryClient, '/api/v1/imports');
      void navigate(`/receivables/opening-balances/${response.data.id}`);
    } catch (problem) {
      setError({
        code: isApiError(problem) ? problem.code : '',
        message: describe(problem),
      });
    }
  };

  const columns: DataTableColumn<ImportJob>[] = [
    {
      id: 'file',
      header: t('imports.fileName'),
      primary: true,
      cell: (job) => (
        <Link
          to={`/receivables/opening-balances/${job.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {job.fileName}
        </Link>
      ),
    },
    {
      id: 'status',
      header: t('master.status'),
      cell: (job) => <ImportStatusBadge status={job.status} />,
    },
    {
      id: 'rows',
      header: t('imports.rows'),
      cell: (job) => t('imports.rowsSummary', { total: job.rowsTotal, failed: job.rowsFailed }),
    },
    {
      id: 'created',
      header: t('imports.created'),
      cell: (job) => formatters.dateTime(job.createdAt),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('receivables.opening.title')}
        description={t('receivables.opening.description')}
      />
      <div className="grid gap-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('receivables.opening.formatTitle')}</CardTitle>
            <CardDescription>{t('receivables.opening.formatBody')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <pre dir="ltr" className="overflow-x-auto rounded-md border bg-muted/50 p-3 text-sm">
              {'retailer_code,amount_minor,effective_date\nRT-0001,125000,2026-12-31'}
            </pre>
            <ul className="list-disc space-y-1 ps-5 text-sm text-muted-foreground">
              <li>{t('receivables.opening.ruleCode')}</li>
              <li>{t('receivables.opening.ruleAmount')}</li>
              <li>{t('receivables.opening.ruleDate')}</li>
              <li>{t('receivables.opening.ruleOnce')}</li>
            </ul>
            <Alert variant="info" title={t('imports.allOrNothingTitle')}>
              {t('imports.allOrNothing')}
            </Alert>
            {error ? (
              <Alert
                variant={error.code === 'OPENING_IMPORT_AFTER_GO_LIVE' ? 'warning' : 'destructive'}
                title={
                  error.code === 'OPENING_IMPORT_AFTER_GO_LIVE'
                    ? t('receivables.opening.afterGoLiveTitle')
                    : undefined
                }
              >
                {error.message}
                {error.code === 'OPENING_IMPORT_AFTER_GO_LIVE'
                  ? ` ${t('receivables.opening.afterGoLiveBody')}`
                  : null}
              </Alert>
            ) : null}
            <Field label={t('imports.file')} hint={t('imports.fileHint')}>
              {(control) => (
                <Input
                  {...control}
                  type="file"
                  accept=".csv,text/csv"
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setError(null);
                  }}
                />
              )}
            </Field>
            <div className="flex flex-wrap gap-2">
              <Button loading={create.isPending} disabled={!file} onClick={() => void upload()}>
                <Upload aria-hidden="true" />
                {t('imports.upload.submit')}
              </Button>
              <Button
                variant="outline"
                loading={downloading}
                onClick={() => void downloadTemplate()}
              >
                <Download aria-hidden="true" />
                {t('imports.template')}
              </Button>
            </div>
          </CardContent>
        </Card>

        <section aria-labelledby="opening-history" className="grid gap-3">
          <h2 id="opening-history" className="text-lg font-semibold">
            {t('imports.history')}
          </h2>
          <DataTable
            caption={t('imports.history')}
            columns={columns}
            rows={rows}
            getRowId={(job) => job.id}
            getRowLabel={(job) => job.fileName}
            isLoading={history.isPending}
            error={
              history.isError
                ? { message: describe(history.error), requestId: history.error.requestId }
                : undefined
            }
            onRetry={() => void history.refetch()}
            hasNextPage={history.hasNextPage}
            isFetchingNextPage={history.isFetchingNextPage}
            onLoadMore={() => void history.fetchNextPage()}
            empty={<EmptyState title={t('imports.empty')} />}
          />
        </section>
      </div>
    </>
  );
}
