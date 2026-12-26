import { Button, NotFoundState } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';

/** DW-SYS-02 (404). */
export function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <NotFoundState
      action={
        <Button asChild variant="outline">
          <Link to="/">{t('common.goHome')}</Link>
        </Button>
      }
    />
  );
}
