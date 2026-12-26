import {
  downloadImportTemplate,
  invalidateApiPath,
  useCreateImport,
  useListImportsInfinite,
  type ImportJob,
  type ImportStatus,
  type ImportType,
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
  FilterSelect,
  Input,
  ListToolbar,
  NativeSelect,
  useErrorMessage,
  useListState,
  useProblemHandler,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { IMPORT_TYPES, saveFile, slugOf } from './import-types';
import { ImportStatusBadge } from './import-status-badge';

const STATUSES: ImportStatus[] = ['QUEUED', 'VALIDATING', 'FAILED', 'COMPLETED', 'CANCELLED'];

function UploadCard({ type, onType }: { type: ImportType; onType: (type: ImportType) => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const create = useCreateImport();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);

  const downloadTemplate = async () => {
    setDownloading(true);
    try {
      const response = await downloadImportTemplate(slugOf(type));
      saveFile(String(response.data), `${slugOf(type)}-template.csv`);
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
      // One new Idempotency-Key per attempt: a retried click is a new upload.
      const response = await create.mutateAsync({
        type: slugOf(type),
        data: { file },
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      await invalidateApiPath(queryClient, '/api/v1/imports');
      void navigate(`/master/imports/${response.data.id}`);
    } catch (problem) {
      setError(describe(problem));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('imports.upload.title')}</CardTitle>
        <CardDescription>{t('imports.upload.description')}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        <Alert variant="info" title={t('imports.allOrNothingTitle')}>
          {t('imports.allOrNothing')}
        </Alert>
        {error ? <Alert variant="destructive">{error}</Alert> : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t('imports.type')}>
            {(control) => (
              <NativeSelect
                {...control}
                value={type}
                onChange={(event) => {
                  onType(event.target.value as ImportType);
                  setError(null);
                }}
              >
                {IMPORT_TYPES.map((entry) => (
                  <option key={entry.type} value={entry.type}>
                    {t(`imports.types.${entry.type}`)}
                  </option>
                ))}
              </NativeSelect>
            )}
          </Field>
          <Field label={t('imports.file')} hint={t('imports.fileHint')}>
            {(control) => (
              <Input
                {...control}
                ref={input}
                type="file"
                accept=".csv,text/csv"
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setError(null);
                }}
              />
            )}
          </Field>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button loading={create.isPending} disabled={!file} onClick={() => void upload()}>
            <Upload aria-hidden="true" />
            {t('imports.upload.submit')}
          </Button>
          <Button variant="outline" loading={downloading} onClick={() => void downloadTemplate()}>
            <Download aria-hidden="true" />
            {t('imports.template')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** DW-MD-13: import a CSV and see the history. Needs `imports.catalogue` (route guard). */
export function ImportsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const [params, setParams] = useSearchParams();
  const state = useListState([params, setParams], { filters: ['type', 'status'] });
  const typeParam = IMPORT_TYPES.find((entry) => entry.type === params.get('upload'))?.type;
  const [uploadType, setUploadType] = useState<ImportType>(typeParam ?? 'PRODUCTS');

  const type = IMPORT_TYPES.find((entry) => entry.type === state.filters.type)?.type;
  const status = STATUSES.find((value) => value === state.filters.status);
  const query = useListImportsInfinite(
    { limit: 25, ...(type ? { type } : {}), ...(status ? { status } : {}) },
    { query: pageOptions },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<ImportJob>[] = [
    {
      id: 'file',
      header: t('imports.fileName'),
      primary: true,
      cell: (job) => (
        <Link
          to={`/master/imports/${job.id}`}
          className="font-medium text-primary underline-offset-4 hover:underline"
        >
          {job.fileName}
        </Link>
      ),
    },
    { id: 'type', header: t('imports.typeShort'), cell: (job) => t(`imports.types.${job.type}`) },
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
    {
      id: 'completed',
      header: t('imports.completed'),
      hideOnCard: true,
      cell: (job) => (job.completedAt ? formatters.dateTime(job.completedAt) : '—'),
    },
  ];

  return (
    <>
      <PageHeader title={t('imports.title')} description={t('imports.description')} />
      <div className="grid gap-6">
        <UploadCard type={uploadType} onType={setUploadType} />
        <section aria-labelledby="import-history" className="grid gap-3">
          <h2 id="import-history" className="text-lg font-semibold">
            {t('imports.history')}
          </h2>
          <ListToolbar hasFilters={state.hasFilters} onClear={state.clear}>
            <FilterSelect
              label={t('imports.typeShort')}
              value={state.filters.type ?? ''}
              onChange={(value) => state.setFilter('type', value)}
              options={IMPORT_TYPES.map((entry) => ({
                value: entry.type,
                label: t(`imports.types.${entry.type}`),
              }))}
            />
            <FilterSelect
              label={t('master.status')}
              value={state.filters.status ?? ''}
              onChange={(value) => state.setFilter('status', value)}
              options={STATUSES.map((value) => ({ value, label: t(`imports.status.${value}`) }))}
            />
          </ListToolbar>
          <DataTable
            caption={t('imports.history')}
            columns={columns}
            rows={rows}
            getRowId={(job) => job.id}
            getRowLabel={(job) => job.fileName}
            isLoading={query.isPending}
            error={
              query.isError
                ? { message: describe(query.error), requestId: query.error.requestId }
                : undefined
            }
            onRetry={() => void query.refetch()}
            hasNextPage={query.hasNextPage}
            isFetchingNextPage={query.isFetchingNextPage}
            onLoadMore={() => void query.fetchNextPage()}
            empty={
              <EmptyState
                title={state.hasFilters ? t('imports.emptyFiltered') : t('imports.empty')}
              />
            }
          />
        </section>
      </div>
    </>
  );
}
