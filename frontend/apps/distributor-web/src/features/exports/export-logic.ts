import type { ExportJob } from '@distributor/api-client';

/** Poll after 1 s, 2 s, 5 s, then every 5 s (FE-7.03). `count` is the number of polls so far. */
export const EXPORT_POLL_DELAYS_MS = [1000, 2000, 5000] as const;

export const exportPollDelay = (count: number): number =>
  EXPORT_POLL_DELAYS_MS[Math.min(Math.max(count - 1, 0), EXPORT_POLL_DELAYS_MS.length - 1)] ?? 5000;

/** Not finished yet: the screen keeps polling. */
export const isActiveExport = (job: Pick<ExportJob, 'status'> | undefined): boolean =>
  job?.status === 'QUEUED' || job?.status === 'RUNNING';

/** The three exports the API offers from list pages. */
export type ExportKind = 'orders' | 'stock-balances' | 'receivables';

export const exportFileName = (kind: string, now: Date = new Date()): string =>
  `${kind.toLowerCase().replaceAll('_', '-')}-${now.toISOString().slice(0, 10)}.csv`;
