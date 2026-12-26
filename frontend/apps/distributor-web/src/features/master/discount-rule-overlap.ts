import type { DiscountRule } from '@distributor/api-client';

/** What decides whether two rules compete for the same order line. */
export interface RuleScope {
  productId: string | null;
  categoryId: string | null;
  /** `null` = all retailers. */
  priceListId: string | null;
  /** Business dates (`YYYY-MM-DD`, compared as text). */
  validFrom: string;
  /** `null` or empty = no end date. */
  validTo: string | null;
}

/** An empty end date means open-ended. */
const endOf = (validTo: string | null): string | null => (validTo === '' ? null : validTo);

/** Inclusive date ranges overlap unless one ends before the other starts. */
export const rangesOverlap = (a: RuleScope, b: RuleScope): boolean => {
  const aEnd = endOf(a.validTo);
  const bEnd = endOf(b.validTo);
  return (aEnd === null || aEnd >= b.validFrom) && (bEnd === null || bEnd >= a.validFrom);
};

/** Same product, or same category (a product rule and a category rule are different targets). */
export const sameTarget = (a: RuleScope, b: RuleScope): boolean =>
  (a.productId !== null && a.productId === b.productId) ||
  (a.categoryId !== null && a.categoryId === b.categoryId);

/** Same price list, or both for all retailers. */
export const sameScope = (a: RuleScope, b: RuleScope): boolean => a.priceListId === b.priceListId;

/**
 * Other ACTIVE rules that apply to the same target, for the same retailers, on at least one
 * common day. The server picks the rule with the largest discount (priority breaks ties) and
 * does not refuse an overlap, so this only warns. `self` is left out when editing a rule.
 */
export const findOverlappingRules = (
  candidate: RuleScope,
  rules: readonly DiscountRule[],
  self?: string,
): DiscountRule[] =>
  rules.filter(
    (rule) =>
      rule.id !== self &&
      rule.status === 'ACTIVE' &&
      sameTarget(candidate, rule) &&
      sameScope(candidate, rule) &&
      rangesOverlap(candidate, rule),
  );
