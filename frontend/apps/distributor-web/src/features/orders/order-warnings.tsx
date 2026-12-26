import type { OrderWarning } from '@distributor/api-client';
import { Alert } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { asNumber } from './order-types';

/** Non-fatal `warnings[]` of a successful response, e.g. FREE_GOODS_REDUCED (D48). */
export function OrderWarnings({ warnings }: { warnings: readonly OrderWarning[] }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  if (warnings.length === 0) return null;
  return (
    <Alert variant="warning" title={t('orders.warnings.title')}>
      <ul className="grid gap-1">
        {warnings.map((warning, index) => {
          const requested = asNumber(warning.data.requestedBase);
          const allocated = asNumber(warning.data.allocatedBase);
          const known =
            warning.code === 'FREE_GOODS_REDUCED' &&
            requested !== undefined &&
            allocated !== undefined;
          return (
            <li key={`${warning.code}-${warning.pointer}-${index}`}>
              {known
                ? t('orders.warnings.FREE_GOODS_REDUCED', {
                    requested: formatters.number(requested),
                    allocated: formatters.number(allocated),
                  })
                : warning.detail}
            </li>
          );
        })}
      </ul>
    </Alert>
  );
}
