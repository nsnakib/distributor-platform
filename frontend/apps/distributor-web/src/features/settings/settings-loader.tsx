import { useGetTenantSettings, type TenantSettings } from '@distributor/api-client';
import { ErrorState, PageSkeleton, useErrorMessage } from '@distributor/ui';
import type { ReactNode } from 'react';

/** `GET /tenant-settings`: loading and error states around a screen that needs the settings. */
export function SettingsLoader({
  children,
}: {
  children: (settings: TenantSettings) => ReactNode;
}) {
  const describe = useErrorMessage();
  const settings = useGetTenantSettings({ query: { select: (response) => response.data } });
  if (settings.isPending) return <PageSkeleton />;
  if (settings.isError) {
    return (
      <ErrorState
        message={describe(settings.error)}
        requestId={settings.error.requestId}
        onRetry={() => void settings.refetch()}
      />
    );
  }
  return <>{children(settings.data)}</>;
}
