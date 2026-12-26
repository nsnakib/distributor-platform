import { useMemo } from 'react';
import { usePermission } from '../../auth/use-permission';
import { useWarehouseLookup } from '../master/lookups';

/**
 * Active warehouses as select options. Needs `warehouses.read`; `canRead` is false for users
 * without it (the form then explains why the list is empty).
 */
export const useActiveWarehouses = () => {
  const lookup = useWarehouseLookup();
  const { allowed } = usePermission('warehouses.read');
  const options = useMemo(
    () =>
      lookup.items
        .filter((warehouse) => warehouse.status === 'ACTIVE')
        .map((warehouse) => ({ value: warehouse.id, label: warehouse.name })),
    [lookup.items],
  );
  return { options, byId: lookup.byId, isLoading: lookup.isLoading, canRead: allowed !== false };
};
