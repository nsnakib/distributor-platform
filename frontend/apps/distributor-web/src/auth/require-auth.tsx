import { useSession } from '@distributor/api-client/react';
import { PageSkeleton } from '@distributor/ui';
import { Navigate, Outlet, useLocation } from 'react-router';
import { loginPathFor } from '../lib/safe-redirect';

/** Protected area: waits for the silent refresh, then sends anonymous users to the login page. */
export function RequireAuth() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'restoring') {
    return (
      <div className="mx-auto max-w-5xl p-6">
        <PageSkeleton />
      </div>
    );
  }
  if (status === 'anonymous') return <Navigate to={loginPathFor(location)} replace />;
  return <Outlet />;
}

/** Login-type pages: signed-in users go straight to where they wanted to be. */
export function RedirectIfAuthenticated() {
  const { status } = useSession();
  const location = useLocation();
  if (status === 'restoring') {
    return (
      <div className="mx-auto max-w-md p-6">
        <PageSkeleton rows={3} />
      </div>
    );
  }
  if (status === 'authenticated') {
    const next = new URLSearchParams(location.search).get('next');
    return <Navigate to={next?.startsWith('/') && !next.startsWith('//') ? next : '/'} replace />;
  }
  return <Outlet />;
}
