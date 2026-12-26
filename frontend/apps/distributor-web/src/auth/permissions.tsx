import { ErrorState, PageSkeleton, PermissionDenied, useErrorMessage } from '@distributor/ui';
import type { ReactNode } from 'react';
import { usePermission, type Permission } from './use-permission';
import { useMe } from './use-me';

/** Render children only for users holding `permission`; otherwise `fallback` (default: nothing). */
export function Can({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const { allowed } = usePermission(permission);
  return <>{allowed ? children : fallback}</>;
}

/**
 * Route guard: a direct URL the user may not open shows the permission-denied state (UX 3.2,
 * DW-SYS-02), never a blank page.
 */
export function RequirePermission({
  permission,
  children,
}: {
  permission: Permission;
  children: ReactNode;
}) {
  const me = useMe();
  const describe = useErrorMessage();
  if (me.isPending) return <PageSkeleton />;
  if (me.isError) {
    return <ErrorState message={describe(me.error)} onRetry={() => void me.refetch()} />;
  }
  if (!me.data.permissions.includes(permission)) return <PermissionDenied />;
  return <>{children}</>;
}
