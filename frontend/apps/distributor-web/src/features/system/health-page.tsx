import { getTenantSlug, useGetVersion, type VersionInfo } from '@distributor/api-client';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  ErrorState,
  LanguageSwitcher,
  PageSkeleton,
  useErrorMessage,
} from '@distributor/ui';
import { useTranslation } from 'react-i18next';

/** DW-SYS-03 (`/health`): build and API version, public so it works before sign-in. */
export function HealthPage() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const version = useGetVersion<VersionInfo>({
    query: { retry: false, select: (response) => response.data },
  });

  const rows: [string, string | undefined][] = [
    [t('health.frontend'), __APP_VERSION__],
    [t('health.host'), window.location.host],
    [t('health.tenant'), getTenantSlug() ?? t('health.noTenant')],
    ...(version.data
      ? ([
          [t('health.apiVersion'), version.data.apiVersion],
          [t('health.build'), version.data.build],
          [t('health.commit'), version.data.commit],
          [t('health.cell'), version.data.cell],
        ] as [string, string | undefined][])
      : []),
  ];

  return (
    <main className="mx-auto grid max-w-xl gap-4 p-6">
      <div className="flex justify-end">
        <LanguageSwitcher />
      </div>
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="text-2xl">{t('health.title')}</span>
          </CardTitle>
          <CardDescription>{t('health.description')}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
            {rows.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="font-mono" dir="ltr">
                  <span className="block text-start">{value ?? '—'}</span>
                </dd>
              </div>
            ))}
          </dl>
          {version.isPending ? <PageSkeleton rows={2} /> : null}
          {version.isError ? (
            <ErrorState
              title={t('health.unreachable')}
              message={describe(version.error)}
              requestId={version.error.requestId}
              onRetry={() => void version.refetch()}
            />
          ) : null}
        </CardContent>
      </Card>
    </main>
  );
}
