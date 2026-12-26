import type { PortalScheme } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { Gift, Percent, Tag } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useDisplay } from '../../lib/display';

/** What a scheme gives, in the retailer's words (free goods first, then discounts). */
export function SchemeBadges({ schemes, baseUnit }: { schemes: PortalScheme[]; baseUnit: string }) {
  const { t } = useTranslation();
  const display = useDisplay();
  if (schemes.length === 0) return null;
  const label = (scheme: PortalScheme): string => {
    switch (scheme.type) {
      case 'BUY_X_GET_Y':
        return t('portal.scheme.buyGet', {
          buy: scheme.buyQtyBase ?? 0,
          free: scheme.freeQtyBase ?? 0,
          unit: baseUnit,
        });
      case 'PERCENT':
        return t('portal.scheme.percent', { percent: display.percent(scheme.percentBps ?? 0) });
      case 'FLAT_PER_UNIT':
        return scheme.flatAmountPerUnit
          ? t('portal.scheme.flat', { amount: display.money(scheme.flatAmountPerUnit) })
          : scheme.name;
    }
  };
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label={t('portal.scheme.heading')}>
      {schemes.map((scheme) => (
        <li key={scheme.id}>
          <Badge
            variant={scheme.type === 'BUY_X_GET_Y' ? 'success' : 'warning'}
            title={scheme.name}
          >
            {scheme.type === 'BUY_X_GET_Y' ? (
              <Gift aria-hidden="true" />
            ) : scheme.type === 'PERCENT' ? (
              <Percent aria-hidden="true" />
            ) : (
              <Tag aria-hidden="true" />
            )}
            {label(scheme)}
            {scheme.minQtyBase > 1
              ? ` · ${t('portal.scheme.min', { qty: scheme.minQtyBase, unit: baseUnit })}`
              : ''}
          </Badge>
        </li>
      ))}
    </ul>
  );
}
