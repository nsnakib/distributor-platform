import { authSession, getGetMeQueryKey, tenantQueryKey } from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';
import { PageSkeleton } from '@distributor/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { loginPathFor } from '../../lib/safe-redirect';
import { useOnline } from '../../lib/use-online';
import { getDeliveryRuntime } from './offline/runtime';

/**
 * Sign-in guard of the driver's app. Like `RequireAuth`, but a phone that starts the app without
 * network cannot restore its session: if the person signed in here before, the saved trip opens
 * from storage ("offline session"). Nothing is sent until the real session is back; the API still
 * decides every permission (the saved list only hides buttons).
 */
export function DeliveryGate() {
  const { status, reason } = useSession();
  const online = useOnline();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { store } = getDeliveryRuntime();
  const [offlineSession, setOfflineSession] = useState(false);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (status !== 'anonymous' || offlineSession) return;
    if (online) return;
    let cancelled = false;
    void store.getProfile().then((profile) => {
      if (cancelled) return;
      if (profile) {
        queryClient.setQueryData(tenantQueryKey(getGetMeQueryKey()), {
          data: profile.me,
          status: 200,
          headers: new Headers(),
        });
        setOfflineSession(true);
      }
      setChecked(true);
    });
    return () => {
      cancelled = true;
    };
  }, [status, online, offlineSession, store, queryClient]);

  useEffect(() => {
    // Network is back: restore the real session; the screens keep working meanwhile.
    if (!offlineSession || !online || status !== 'anonymous') return;
    void authSession.restore().finally(() => setOfflineSession(false));
  }, [offlineSession, online, status]);

  useEffect(() => {
    // A sign-out on purpose ends the offline access too.
    if (status === 'anonymous' && reason === 'logout') void store.setProfile(null);
  }, [status, reason, store]);

  if (status === 'restoring') return <PageSkeleton rows={3} />;
  if (status === 'authenticated' || offlineSession) return <Outlet />;
  if (!online && !checked) return <PageSkeleton rows={3} />;
  return <Navigate to={loginPathFor(location)} replace />;
}
