import { useGetVersion, type VersionInfo } from '@distributor/api-client';
import { Card, CardContent, ErrorState, PageSkeleton, useErrorMessage } from '@distributor/ui';
import { useTranslation } from 'react-i18next';

/** Version/health page for the portal host. */
export function HealthPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const version = useGetVersion<VersionInfo>({
    query: { retry: false, select: (response) => response.data },
  });
  return (
    <Card>
      <CardContent className="grid gap-4 pt-6">
        <h1 className="text-xl font-semibold">{t('portal.health.title')}</h1>
        <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t('portal.health.app')}</dt>
          <dd className="font-mono">{__APP_VERSION__}</dd>
          {version.data ? (
            <>
              <dt className="text-muted-foreground">{t('portal.health.apiVersion')}</dt>
              <dd className="font-mono">{version.data.apiVersion}</dd>
              <dt className="text-muted-foreground">{t('portal.health.build')}</dt>
              <dd className="font-mono">{version.data.build}</dd>
            </>
          ) : null}
        </dl>
        {version.isPending ? <PageSkeleton rows={1} /> : null}
        {version.isError ? (
          <ErrorState
            title={t('portal.health.unreachable')}
            message={describe(version.error)}
            onRetry={() => void version.refetch()}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}
