import { Alert, Button } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { usePortalErrors } from '../../lib/use-portal-errors';
import { isVersionConflict } from './cart-sync';

/** Why the last cart change did not stick (a double conflict gets a plain explanation). */
export function CartAlert({ error, onDismiss }: { error: unknown; onDismiss: () => void }) {
  const { t } = useTranslation();
  const { message } = usePortalErrors();
  if (!error) return null;
  return (
    <Alert variant="destructive" role="alert">
      <div className="grid gap-2">
        <span>{isVersionConflict(error) ? t('portal.cart.conflictFinal') : message(error)}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="justify-self-start"
          onClick={onDismiss}
        >
          {t('common.close')}
        </Button>
      </div>
    </Alert>
  );
}
