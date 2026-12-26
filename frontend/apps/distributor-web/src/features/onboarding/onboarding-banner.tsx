import { useGetOnboardingChecklist, type OnboardingChecklist } from '@distributor/api-client';
import { Alert, Button } from '@distributor/ui';
import { X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useMe } from '../../auth/use-me';
import { usePermissions } from '../../auth/use-permission';
import { BANNER_KEY } from './onboarding-config';

/** Owners see this on the home page until the business is live; it can be dismissed. */
export function OnboardingBanner() {
  const { t } = useTranslation();
  const me = useMe();
  const { permissions } = usePermissions();
  const storageKey = `${BANNER_KEY}:${me.data?.tenant.id ?? ''}`;
  const [dismissed, setDismissed] = useState(() => window.localStorage.getItem(storageKey) === '1');
  const eligible =
    me.data?.roles.includes('OWNER') === true && permissions.has('settings.read') && !dismissed;
  const checklist = useGetOnboardingChecklist<OnboardingChecklist>({
    query: { enabled: eligible, select: (response) => response.data },
  });
  if (!eligible || !checklist.data || checklist.data.live) return null;
  const required = checklist.data.steps.filter((step) => step.required);
  const done = required.filter((step) => step.done).length;
  return (
    <Alert variant="info" className="mb-6" title={t('onboarding.banner.title')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{t('onboarding.banner.body', { done, required: required.length })}</span>
        <div className="flex items-center gap-2">
          <Button asChild size="sm">
            <Link to="/onboarding">{t('onboarding.banner.open')}</Link>
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('onboarding.banner.dismiss')}
            onClick={() => {
              window.localStorage.setItem(storageKey, '1');
              setDismissed(true);
            }}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
      </div>
    </Alert>
  );
}
