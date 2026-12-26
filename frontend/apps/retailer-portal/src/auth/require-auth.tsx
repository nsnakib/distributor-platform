import { useSession } from '@distributor/api-client/react';
import { PageSkeleton } from '@distributor/ui';
import { Suspense } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { OfflineState } from '../components/query-gate';
import { loginPathFor, safeNextPath } from '../lib/safe-redirect';
import { useOnline } from '../lib/use-online';

/** The session is being restored; without a connection that cannot happen, so say so. */
const Restoring = () => {
  const online = useOnline();
  return (
    <div className="mx-auto max-w-md p-4">
      {online ? (
        <PageSkeleton rows={3} />
      ) : (
        <OfflineState onRetry={() => window.location.reload()} />
      )}
    </div>
  );
};

/** Portal pages need a retailer session (restored silently from the refresh cookie). */
export function RequireAuth() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'restoring') return <Restoring />;
  if (status === 'anonymous') return <Navigate to={loginPathFor(location)} replace />;
  return (
    <Suspense fallback={<Restoring />}>
      <Outlet />
    </Suspense>
  );
}

export function RedirectIfAuthenticated() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'restoring') return <Restoring />;
  if (status === 'authenticated') {
    return <Navigate to={safeNextPath(new URLSearchParams(location.search).get('next'))} replace />;
  }
  return <Outlet />;
}
