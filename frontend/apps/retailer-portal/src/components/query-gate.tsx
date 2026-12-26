import { ApiError } from '@distributor/api-client';
import { Button, ErrorState, PageSkeleton, PermissionDenied } from '@distributor/ui';
import { WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { usePortalErrors } from '../lib/use-portal-errors';

export interface GateQuery<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  fetchStatus: 'fetching' | 'paused' | 'idle';
  refetch: () => unknown;
}

/**
 * The four states every portal screen has besides its content: loading (skeleton), offline (a
 * request that waits for the network), error with retry, and permission denied.
 */
export function QueryGate<T>({
  query,
  rows = 4,
  children,
}: {
  query: GateQuery<T>;
  rows?: number;
  children: (data: T) => ReactNode;
}) {
  if (query.data !== undefined) return children(query.data);
  if (query.isPending) {
    if (query.fetchStatus === 'paused')
      return <OfflineState onRetry={() => void query.refetch()} />;
    return <PageSkeleton rows={rows} />;
  }
  if (query.isError) {
    return <QueryError error={query.error} onRetry={() => void query.refetch()} />;
  }
  return null;
}

/**
 * A failed read: "no access" for a 403 (a retry cannot help), the offline state for a dead
 * network, otherwise the error with its message and a retry.
 */
export function QueryError({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { t } = useTranslation();
  const { message } = usePortalErrors();
  if (error instanceof ApiError && error.status === 403) return <PermissionDenied />;
  if (error instanceof ApiError && error.status === 0) return <OfflineState onRetry={onRetry} />;
  return <ErrorState title={t('states.error.title')} message={message(error)} onRetry={onRetry} />;
}

export function OfflineState({ onRetry }: { onRetry?: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-3 rounded-lg border border-dashed px-6 py-10 text-center"
    >
      <WifiOff className="size-8 text-muted-foreground" aria-hidden="true" />
      <h2 className="text-base font-semibold">{t('portal.offline.title')}</h2>
      <p className="text-sm text-muted-foreground">{t('portal.offline.body')}</p>
      {onRetry ? (
        <Button type="button" variant="outline" size="touch" onClick={onRetry}>
          {t('common.retry')}
        </Button>
      ) : null}
    </div>
  );
}
