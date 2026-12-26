import { Alert, Button } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useDisplay } from '../../lib/display';
import type { Shortage } from './shortages';

/** D21: no backorders. Say what is short and offer to order what is available. */
export function ShortageSheet({
  shortages,
  busy,
  onOrderAvailable,
}: {
  shortages: Shortage[];
  busy: boolean;
  onOrderAvailable: () => void;
}) {
  const { t } = useTranslation();
  const display = useDisplay();
  return (
    <Alert variant="warning" role="alert" title={t('portal.checkout.shortTitle')}>
      <div className="grid gap-3">
        <p>{t('portal.checkout.shortBody')}</p>
        <ul className="grid gap-1">
          {shortages.map((shortage) => (
            <li key={shortage.productId} className="font-medium text-foreground">
              {t('portal.checkout.shortLine', {
                name: shortage.name,
                wanted: display.number(shortage.requestedBase),
                available: display.number(shortage.availableBase),
              })}
            </li>
          ))}
        </ul>
        <Button type="button" size="touch" loading={busy} onClick={onOrderAvailable}>
          {t('portal.checkout.orderAvailable')}
        </Button>
        <Button asChild variant="outline" size="touch">
          <Link to="/cart">{t('portal.checkout.editCart')}</Link>
        </Button>
      </div>
    </Alert>
  );
}
