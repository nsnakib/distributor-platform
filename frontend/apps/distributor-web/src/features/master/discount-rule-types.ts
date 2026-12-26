import type { DiscountRule, DiscountRuleType } from '@distributor/api-client';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../auth/use-me';
import { useTenantMoney } from '../../lib/tenant-money';

export const RULE_TYPES: DiscountRuleType[] = ['PERCENT', 'FLAT_PER_UNIT', 'BUY_X_GET_Y'];

/** Today as `YYYY-MM-DD` in the tenant's time zone (rule validity is a business date). */
export const useTenantToday = (): string => {
  const me = useMe();
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: me.data?.tenant.timeZone ?? 'UTC',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
};

/** What the rule gives, as text: "7.5%", "৳5.00" off per unit, or "Buy 24, get 2 free". */
export const useRuleValueText = (): ((rule: DiscountRule) => string) => {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const money = useTenantMoney();
  return (rule) => {
    if (rule.type === 'PERCENT') return formatters.percentFromBps(rule.percentBps ?? 0);
    if (rule.type === 'FLAT_PER_UNIT') return money.format(rule.flatAmountMinor ?? 0);
    return t('discountRules.buyGet', { buy: rule.buyQtyBase ?? 0, free: rule.freeQtyBase ?? 0 });
  };
};
