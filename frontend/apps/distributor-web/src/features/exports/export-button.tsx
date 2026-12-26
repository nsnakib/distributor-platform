import {
  invalidateApiPath,
  useCreateExport,
  useGetExport,
  type ExportJob,
} from '@distributor/api-client';
import { Button, useErrorMessage } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Download, FileDown } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDownloadExportFile } from './use-download-export';
import { exportPollDelay, isActiveExport, type ExportKind } from './export-logic';

/**
 * "Export CSV" of a list page: starts the export, polls its status (1 s, 2 s, 5 s, then every
 * 5 s) until it is COMPLETED, then offers the download. FAILED, EXPIRED and a gone file (410
 * EXPORT_EXPIRED) are shown in words; the whole thing sits in a polite live region.
 */
export function ExportButton({ type }: { type: ExportKind }) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const queryClient = useQueryClient();
  const create = useCreateExport();
  const { download, downloading, problem: downloadProblem } = useDownloadExportFile();
  const [jobId, setJobId] = useState<string | null>(null);
  const [startProblem, setStartProblem] = useState<string | null>(null);

  const job = useGetExport<ExportJob>(jobId ?? '', {
    query: {
      enabled: jobId !== null,
      select: (response) => response.data,
      staleTime: 0,
      refetchInterval: (query) =>
        isActiveExport(query.state.data?.data)
          ? exportPollDelay(query.state.dataUpdateCount)
          : false,
    },
  });

  const start = async () => {
    setStartProblem(null);
    setJobId(null);
    try {
      const response = await create.mutateAsync({
        type,
        // Every click is a new export on purpose, so every click gets its own key.
        headers: { 'Idempotency-Key': crypto.randomUUID() },
      });
      setJobId(response.data.id);
      void invalidateApiPath(queryClient, '/api/v1/exports');
    } catch (error) {
      setStartProblem(describe(error));
    }
  };

  const data = job.data;
  const busy = create.isPending || (jobId !== null && (job.isPending || isActiveExport(data)));
  const ready = data?.status === 'COMPLETED' && !job.isError;
  const failure =
    startProblem ??
    (job.isError ? describe(job.error) : null) ??
    (data?.status === 'FAILED' ? t('exports.failed') : null) ??
    downloadProblem;
  const notice =
    failure ??
    (data?.status === 'EXPIRED' ? t('exports.expired') : null) ??
    (busy && jobId !== null ? t('exports.preparing') : null);

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" loading={busy} onClick={() => void start()}>
        <FileDown aria-hidden="true" />
        {t('exports.button')}
      </Button>
      {ready ? (
        <Button variant="secondary" loading={downloading} onClick={() => void download(data)}>
          <Download aria-hidden="true" />
          {t('exports.download')}
        </Button>
      ) : null}
      <div role="status" aria-live="polite" className="text-sm text-muted-foreground">
        {ready ? (
          <span>
            {t('exports.ready', { count: data.rowCount ?? 0 })}{' '}
            <Link to="/exports" className="text-primary underline-offset-4 hover:underline">
              {t('exports.mine')}
            </Link>
          </span>
        ) : null}
        {notice ? (
          <span className={failure ? 'block text-destructive' : 'block'}>{notice}</span>
        ) : null}
      </div>
    </div>
  );
}
