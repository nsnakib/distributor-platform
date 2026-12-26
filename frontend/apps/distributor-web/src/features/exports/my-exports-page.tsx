import { useListExportsInfinite, type ExportJob } from '@distributor/api-client';
import {
  Badge,
  Button,
  DataTable,
  EmptyState,
  useErrorMessage,
  type DataTableColumn,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PageHeader } from '../../layout/page-header';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { isActiveExport } from './export-logic';
import { useDownloadExportFile } from './use-download-export';

const STATUS_VARIANT = {
  QUEUED: 'secondary',
  RUNNING: 'secondary',
  COMPLETED: 'success',
  FAILED: 'destructive',
  EXPIRED: 'outline',
} as const;

/** FE-7.03: the caller's own export jobs; running ones refresh every 5 seconds. */
export function MyExportsPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const { download, downloading, problem } = useDownloadExportFile();
  const query = useListExportsInfinite(
    { limit: 25 },
    {
      query: {
        ...pageOptions,
        refetchInterval: (state) =>
          state.state.data?.pages.some((page) => page.data.items.some((job) => isActiveExport(job)))
            ? 5000
            : false,
      },
    },
  );
  const rows = flattenPages(query.data);

  const columns: DataTableColumn<ExportJob>[] = [
    {
      id: 'type',
      header: t('exports.columns.type'),
      primary: true,
      cell: (job) => t(`exports.type.${job.type}`),
    },
    {
      id: 'status',
      header: t('exports.columns.status'),
      cell: (job) => (
        <Badge variant={STATUS_VARIANT[job.status]} data-state={job.status}>
          {t(`exports.status.${job.status}`)}
        </Badge>
      ),
    },
    {
      id: 'rows',
      header: t('exports.columns.rows'),
      hideOnCard: true,
      cell: (job) => (job.rowCount === null ? '—' : formatters.number(job.rowCount)),
    },
    {
      id: 'size',
      header: t('exports.columns.size'),
      hideOnCard: true,
      cell: (job) =>
        job.fileSizeBytes === null
          ? '—'
          : t('exports.kilobytes', {
              size: formatters.number(Math.max(1, Math.round(job.fileSizeBytes / 1024))),
            }),
    },
    {
      id: 'created',
      header: t('exports.columns.created'),
      cell: (job) => formatters.dateTime(job.createdAt),
    },
    {
      id: 'expires',
      header: t('exports.columns.expires'),
      hideOnCard: true,
      cell: (job) => (job.expiresAt ? formatters.dateTime(job.expiresAt) : '—'),
    },
    {
      id: 'file',
      header: t('exports.columns.file'),
      cell: (job) =>
        job.status === 'COMPLETED' ? (
          <Button
            size="sm"
            variant="outline"
            loading={downloading}
            aria-label={t('exports.downloadFor', { type: t(`exports.type.${job.type}`) })}
            onClick={() => void download(job)}
          >
            <Download aria-hidden="true" />
            {t('exports.download')}
          </Button>
        ) : job.status === 'FAILED' ? (
          <span className="text-sm text-destructive">{t('exports.failed')}</span>
        ) : job.status === 'EXPIRED' ? (
          <span className="text-sm text-muted-foreground">{t('exports.expired')}</span>
        ) : (
          <span className="text-sm text-muted-foreground">{t('exports.preparing')}</span>
        ),
    },
  ];

  return (
    <>
      <PageHeader title={t('exports.title')} description={t('exports.description')} />
      {problem ? (
        <p role="alert" className="mb-3 text-sm text-destructive">
          {problem}
        </p>
      ) : null}
      <DataTable
        caption={t('exports.title')}
        columns={columns}
        rows={rows}
        getRowId={(job) => job.id}
        getRowLabel={(job) => t(`exports.type.${job.type}`)}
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
        isRefreshing={query.isFetching && !query.isFetchingNextPage && !query.isPending}
        empty={<EmptyState title={t('exports.empty')} description={t('exports.emptyBody')} />}
      />
    </>
  );
}
