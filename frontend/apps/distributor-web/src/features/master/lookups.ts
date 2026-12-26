import {
  useListCategoriesInfinite,
  useListPriceListsInfinite,
  useListRoutesInfinite,
  useListTaxRatesInfinite,
  useListWarehousesInfinite,
} from '@distributor/api-client';
import { useMemo } from 'react';
import { usePermission } from '../../auth/use-permission';
import { pageOptions, useAllPages } from '../../lib/pagination';

/** Reference lists loaded completely for selects and for resolving ids to names. */
const LOOKUP_PARAMS = { limit: 200, includeArchived: true } as const;
const LOOKUP_QUERY = { ...pageOptions, staleTime: 60_000 } as const;

const index = <T extends { id: string }>(items: T[]) =>
  new Map(items.map((item) => [item.id, item]));

export const useCategoryLookup = () => {
  const { allowed } = usePermission('catalogue.read');
  const all = useAllPages(
    useListCategoriesInfinite(LOOKUP_PARAMS, {
      query: { ...LOOKUP_QUERY, enabled: allowed === true },
    }),
  );
  const byId = useMemo(() => index(all.items), [all.items]);
  return { ...all, byId };
};

export const useWarehouseLookup = () => {
  const { allowed } = usePermission('warehouses.read');
  const all = useAllPages(
    useListWarehousesInfinite(LOOKUP_PARAMS, {
      query: { ...LOOKUP_QUERY, enabled: allowed === true },
    }),
  );
  const byId = useMemo(() => index(all.items), [all.items]);
  return { ...all, byId };
};

export const useRouteLookup = () => {
  const { allowed } = usePermission('routes.read');
  const all = useAllPages(
    useListRoutesInfinite(LOOKUP_PARAMS, { query: { ...LOOKUP_QUERY, enabled: allowed === true } }),
  );
  const byId = useMemo(() => index(all.items), [all.items]);
  return { ...all, byId };
};

export const usePriceListLookup = () => {
  const { allowed } = usePermission('pricing.read');
  const all = useAllPages(
    useListPriceListsInfinite(LOOKUP_PARAMS, {
      query: { ...LOOKUP_QUERY, enabled: allowed === true },
    }),
  );
  const byId = useMemo(() => index(all.items), [all.items]);
  return { ...all, byId };
};

export const useTaxRateLookup = () => {
  const { allowed } = usePermission('settings.read');
  const all = useAllPages(
    useListTaxRatesInfinite(LOOKUP_PARAMS, {
      query: { ...LOOKUP_QUERY, enabled: allowed === true },
    }),
  );
  return all;
};
