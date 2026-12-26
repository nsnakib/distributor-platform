import { Button, NotFoundState } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <NotFoundState
      action={
        <Button asChild size="touch" variant="outline">
          <Link to="/">{t('common.goHome')}</Link>
        </Button>
      }
    />
  );
}
