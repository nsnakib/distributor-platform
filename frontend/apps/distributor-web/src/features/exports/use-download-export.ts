import { downloadExport, type ExportJob } from '@distributor/api-client';
import { useErrorMessage } from '@distributor/ui';
import { useState } from 'react';
import { saveFile } from '../master/import-types';
import { exportFileName } from './export-logic';

/** Downloads a finished export through the API (the file needs the bearer token). */
export const useDownloadExportFile = () => {
  const describe = useErrorMessage();
  const [downloading, setDownloading] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const download = async (job: Pick<ExportJob, 'id' | 'type'>) => {
    setDownloading(true);
    setProblem(null);
    try {
      const response = await downloadExport(job.id);
      // The body of a CSV response is text at runtime (the client typed it as a Blob).
      saveFile(response.data, exportFileName(job.type));
    } catch (error) {
      setProblem(describe(error));
    } finally {
      setDownloading(false);
    }
  };
  return { download, downloading, problem };
};
