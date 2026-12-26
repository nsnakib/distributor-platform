import type { OnboardingStepKey } from '@distributor/api-client';

/** The screen that completes each checklist step (all of them exist since earlier sprints). */
export const STEP_LINKS: Record<OnboardingStepKey, { to: string; permission: string }> = {
  WAREHOUSE: { to: '/master/warehouses', permission: 'warehouses.read' },
  PRODUCTS: { to: '/master/products', permission: 'catalogue.read' },
  PRICE_LIST: { to: '/master/price-lists', permission: 'pricing.read' },
  ROUTES: { to: '/master/routes', permission: 'routes.read' },
  RETAILERS: { to: '/master/retailers', permission: 'retailers.read' },
  TEAM: { to: '/settings/users', permission: 'users.read' },
  OPENING_STOCK: { to: '/stock/opening-import', permission: 'imports.opening-stock' },
  OPENING_BALANCES: {
    to: '/receivables/opening-balances',
    permission: 'imports.opening-balances',
  },
};

export const STEP_KEYS = Object.keys(STEP_LINKS) as OnboardingStepKey[];

export const isStepKey = (value: unknown): value is OnboardingStepKey =>
  typeof value === 'string' && value in STEP_LINKS;

/** Step keys named by the `missingSteps` of an ONBOARDING_INCOMPLETE refusal. */
export const missingStepsOf = (data: Record<string, unknown> | undefined): OnboardingStepKey[] => {
  const value = data?.missingSteps;
  return Array.isArray(value) ? value.filter(isStepKey) : [];
};

export const BANNER_KEY = 'onboarding-banner-dismissed';
