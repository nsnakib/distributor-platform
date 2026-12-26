import { Card, CardContent, CardHeader, CardTitle, PageSkeleton } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { usePermissions } from '../../auth/use-permission';
import { useMe } from '../../auth/use-me';
import { PageHeader } from '../../layout/page-header';
import { NAV_ITEMS } from '../../layout/nav-items';
import { OwnerDashboard } from '../dashboard/owner-dashboard';
import { OnboardingBanner } from '../onboarding/onboarding-banner';
import { RoleBadges } from '../users/labels';

/** Home: the owner dashboard for users with `dashboard.read`, plus roles and quick links (UX 3.1). */
export function HomePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { permissions } = usePermissions();
  if (!me.data) return <PageSkeleton rows={2} />;
  const links = NAV_ITEMS.filter(
    (item) => item.to !== '/' && (!item.permission || permissions.has(item.permission)),
  );
  return (
    <>
      <PageHeader
        title={t('home.welcome', { name: me.data.displayName })}
        description={t('home.subtitle', { tenant: me.data.tenant.name })}
      />
      <OnboardingBanner />
      {permissions.has('dashboard.read') ? <OwnerDashboard /> : null}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('home.yourRoles')}</CardTitle>
          </CardHeader>
          <CardContent>
            <RoleBadges roles={me.data.roles} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>{t('home.quickLinks')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="grid gap-2">
              {links.map((item) => (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className="inline-flex min-h-10 items-center gap-2 text-primary underline-offset-4 hover:underline"
                  >
                    <item.icon className="size-4" aria-hidden="true" />
                    {t(item.labelKey)}
                  </Link>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
