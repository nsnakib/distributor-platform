import { useSession } from '@distributor/api-client/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { notifyError, notifyInfo } from '../lib/notify';

/** Clear cached data on sign-out and say why the session ended. */
export function SessionSync() {
  const { status, reason } = useSession();
  const queryClient = useQueryClient();
  const { t } = useTranslation();
  useEffect(() => {
    if (status !== 'anonymous') return;
    queryClient.clear();
    if (reason === 'expired' || reason === 'revoked')
      notifyError(t('errors.codes.AUTH_REFRESH_INVALID'));
    else if (reason === 'remote-logout') notifyInfo(t('portal.signedOutElsewhere'));
  }, [status, reason, queryClient, t]);
  return null;
}
