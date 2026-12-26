import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { getTenantSlug } from '../tenant';

const tenantPart = (): string => getTenantSlug() ?? '_';

/** Prefix a generated key with the tenant (tech stack 5: keys include tenant and filters). */
export const tenantQueryKey = <K extends QueryKey>(key: K): readonly [string, ...K] =>
  [tenantPart(), ...key] as const;

/**
 * orval `queryOptions` mutator: every generated query/infinite-query key starts with the tenant
 * slug, so a cache can never serve one tenant's data to another.
 */
export const withTenantQueryKey = <T extends { queryKey: QueryKey }>(options: T): T => {
  const key = options.queryKey;
  if (key[0] === tenantPart()) return options;
  return { ...options, queryKey: tenantQueryKey(key) };
};

/**
 * Invalidate every cached query (plain and infinite) for an API path, e.g. `/api/v1/users`.
 * Matches `/api/v1/users` and `/api/v1/users/{id}` keys of the current tenant.
 */
export const invalidateApiPath = (queryClient: QueryClient, path: string): Promise<void> =>
  queryClient.invalidateQueries({
    predicate: (query) =>
      query.queryKey[0] === tenantPart() &&
      query.queryKey.some(
        (part) => typeof part === 'string' && (part === path || part.startsWith(`${path}/`)),
      ),
  });
