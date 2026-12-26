import { useListDiscountRulesInfinite, type DiscountRule } from '@distributor/api-client';
import { usePermission } from '../../auth/use-permission';
import { pageOptions, useAllPages } from '../../lib/pagination';
import { findOverlappingRules, type RuleScope } from './discount-rule-overlap';

/**
 * Every ACTIVE rule (all pages), for the overlap check. The list endpoint is the only source, so
 * the check runs in the browser; it is a hint, the server does not refuse overlapping rules.
 */
export const useActiveRules = (): { rules: DiscountRule[]; isLoading: boolean } => {
  const { allowed } = usePermission('pricing.read');
  const all = useAllPages(
    useListDiscountRulesInfinite(
      { limit: 200, status: 'ACTIVE' },
      { query: { ...pageOptions, staleTime: 30_000, enabled: allowed === true } },
    ),
  );
  return { rules: all.items, isLoading: all.isLoading };
};

/** The rules that overlap `candidate`, once the active rules have loaded (none before). */
export const useOverlappingRules = (candidate: RuleScope | null, self?: string): DiscountRule[] => {
  const { rules, isLoading } = useActiveRules();
  return candidate && !isLoading ? findOverlappingRules(candidate, rules, self) : [];
};
