import { authSession, type Session } from '@distributor/api-client';
import { useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { safeNextPath } from '../lib/safe-redirect';

/** Store the new session in memory and continue to `?next=` (or home). */
export const useCompleteSignIn = () => {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return useCallback(
    (session: Session) => {
      authSession.setSession(session);
      void navigate(safeNextPath(params.get('next')), { replace: true });
    },
    [navigate, params],
  );
};
