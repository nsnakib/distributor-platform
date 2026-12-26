import type { DiscountRule } from '@distributor/api-client';
import { describe, expect, it } from 'vitest';
import {
  findOverlappingRules,
  rangesOverlap,
  sameScope,
  sameTarget,
  type RuleScope,
} from './discount-rule-overlap';

const scope = (overrides: Partial<RuleScope> = {}): RuleScope => ({
  productId: 'prod-1',
  categoryId: null,
  priceListId: null,
  validFrom: '2026-12-01',
  validTo: null,
  ...overrides,
});

const rule = (overrides: Partial<DiscountRule> = {}): DiscountRule => ({
  id: 'dr-1',
  name: 'Eid cola offer',
  type: 'PERCENT',
  priceListId: null,
  productId: 'prod-1',
  categoryId: null,
  percentBps: 750,
  flatAmountMinor: null,
  currency: null,
  buyQtyBase: null,
  freeQtyBase: null,
  minQtyBase: 0,
  validFrom: '2026-12-01',
  validTo: null,
  priority: 0,
  status: 'ACTIVE',
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-01T08:00:00Z',
  version: 1,
  ...overrides,
});

describe('rangesOverlap', () => {
  it('treats the end dates as inclusive', () => {
    const a = scope({ validFrom: '2026-12-01', validTo: '2026-12-10' });
    expect(rangesOverlap(a, scope({ validFrom: '2026-12-10', validTo: '2026-12-20' }))).toBe(true);
    expect(rangesOverlap(a, scope({ validFrom: '2026-12-11', validTo: '2026-12-20' }))).toBe(false);
  });

  it('treats a missing or empty end as open-ended, in both directions', () => {
    const open = scope({ validFrom: '2026-12-05', validTo: null });
    expect(rangesOverlap(open, scope({ validFrom: '2027-06-01', validTo: '2027-06-30' }))).toBe(
      true,
    );
    expect(rangesOverlap(scope({ validFrom: '2027-06-01', validTo: '' }), open)).toBe(true);
    expect(rangesOverlap(open, scope({ validFrom: '2026-11-01', validTo: '2026-12-04' }))).toBe(
      false,
    );
  });

  it('detects a range that contains another', () => {
    const outer = scope({ validFrom: '2026-01-01', validTo: '2026-12-31' });
    const inner = scope({ validFrom: '2026-06-01', validTo: '2026-06-30' });
    expect(rangesOverlap(outer, inner)).toBe(true);
    expect(rangesOverlap(inner, outer)).toBe(true);
  });
});

describe('sameTarget and sameScope', () => {
  it('matches the same product or the same category only', () => {
    expect(sameTarget(scope(), scope())).toBe(true);
    expect(sameTarget(scope(), scope({ productId: 'prod-2' }))).toBe(false);
    const category = scope({ productId: null, categoryId: 'cat-1' });
    expect(sameTarget(category, scope({ productId: null, categoryId: 'cat-1' }))).toBe(true);
    expect(sameTarget(category, scope({ productId: null, categoryId: 'cat-2' }))).toBe(false);
    // A product rule and a category rule are different targets, and two empty targets never match.
    expect(sameTarget(category, scope())).toBe(false);
    expect(sameTarget(scope({ productId: null }), scope({ productId: null }))).toBe(false);
  });

  it('matches the same price list, or both for all retailers', () => {
    expect(sameScope(scope(), scope())).toBe(true);
    expect(sameScope(scope({ priceListId: 'pl-1' }), scope({ priceListId: 'pl-1' }))).toBe(true);
    expect(sameScope(scope({ priceListId: 'pl-1' }), scope())).toBe(false);
    expect(sameScope(scope({ priceListId: 'pl-1' }), scope({ priceListId: 'pl-2' }))).toBe(false);
  });
});

describe('findOverlappingRules', () => {
  it('returns active rules with the same target, scope and an overlapping range', () => {
    const hit = rule({ id: 'hit' });
    const found = findOverlappingRules(scope({ validFrom: '2026-12-15', validTo: '2026-12-31' }), [
      hit,
      rule({ id: 'other-product', productId: 'prod-2' }),
      rule({ id: 'other-list', priceListId: 'pl-1' }),
      rule({ id: 'ended', validTo: '2026-12-10' }),
      rule({ id: 'inactive', status: 'INACTIVE' }),
      rule({ id: 'archived', status: 'ARCHIVED' }),
      rule({ id: 'by-category', productId: null, categoryId: 'cat-1' }),
    ]);
    expect(found.map((r) => r.id)).toEqual(['hit']);
  });

  it('leaves out the rule being edited', () => {
    const rules = [rule({ id: 'self' }), rule({ id: 'peer' })];
    expect(findOverlappingRules(scope(), rules, 'self').map((r) => r.id)).toEqual(['peer']);
    expect(findOverlappingRules(scope(), rules).map((r) => r.id)).toEqual(['self', 'peer']);
  });

  it('matches category rules on the same category and price list', () => {
    const candidate = scope({ productId: null, categoryId: 'cat-1', priceListId: 'pl-1' });
    const found = findOverlappingRules(candidate, [
      rule({ id: 'same', productId: null, categoryId: 'cat-1', priceListId: 'pl-1' }),
      rule({ id: 'all', productId: null, categoryId: 'cat-1' }),
    ]);
    expect(found.map((r) => r.id)).toEqual(['same']);
  });

  it('finds nothing without rules', () => {
    expect(findOverlappingRules(scope(), [])).toEqual([]);
  });
});
