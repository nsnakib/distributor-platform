import { changeLanguage, isLanguage } from '@distributor/ui/i18n';
import { notifyError, toast } from '@distributor/ui';
import { useSession } from '@distributor/api-client/react';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from './use-me';

/**
 * Side effects of session changes: clear all cached server data on sign-out, explain why the
 * session ended, and apply the user's saved language once per sign-in.
 */
export function SessionSync() {
  const { status, reason } = useSession();
  const queryClient = useQueryClient();
  const { t, i18n } = useTranslation();
  const me = useMe();
  const appliedLanguageFor = useRef<string | null>(null);

  useEffect(() => {
    if (status !== 'anonymous') return;
    queryClient.clear();
    appliedLanguageFor.current = null;
    if (reason === 'expired' || reason === 'revoked') {
      notifyError(t('errors.codes.AUTH_REFRESH_INVALID'));
    } else if (reason === 'remote-logout') {
      toast.info(t('auth.signedOutElsewhere'));
    }
  }, [status, reason, queryClient, t]);

  const language = me.data?.language;
  const userId = me.data?.id ?? null;
  useEffect(() => {
    if (!userId || appliedLanguageFor.current === userId) return;
    appliedLanguageFor.current = userId;
    if (isLanguage(language) && language !== i18n.resolvedLanguage) {
      void changeLanguage(i18n, language);
    }
  }, [userId, language, i18n]);

  return null;
}
