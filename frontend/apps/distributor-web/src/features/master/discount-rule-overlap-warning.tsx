import type { DiscountRule } from '@distributor/api-client';
import { Alert } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { useRuleValueText } from './discount-rule-types';

/** The rule-selection explanation: the largest discount wins, priority breaks ties. */
export function OverlapWarning({ overlaps }: { overlaps: readonly DiscountRule[] }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const valueText = useRuleValueText();
  if (overlaps.length === 0) return null;
  return (
    <Alert variant="warning" title={t('discountRules.overlap.title')}>
      <p>{t('discountRules.overlap.intro')}</p>
      <ul className="my-2 grid list-disc gap-1 ps-5">
        {overlaps.map((rule) => (
          <li key={rule.id}>
            <Link
              to={`/master/discount-rules/${rule.id}`}
              className="font-medium underline underline-offset-4"
            >
              {rule.name}
            </Link>{' '}
            {t('discountRules.overlap.detail', {
              value: valueText(rule),
              from: formatters.date(rule.validFrom),
              to: rule.validTo ? formatters.date(rule.validTo) : t('discountRules.openEnded'),
              priority: rule.priority,
            })}
          </li>
        ))}
      </ul>
      <p>{t('discountRules.overlap.resolution')}</p>
    </Alert>
  );
}
