import { useListUsersInfinite } from '@distributor/api-client';
import { useMemo } from 'react';
import { usePermission } from '../../auth/use-permission';
import { pageOptions, useAllPages } from '../../lib/pagination';

/** Display names of staff by id (needs `users.read`); movements and requests carry only ids. */
export const useUserNames = (): ReadonlyMap<string, string> => {
  const { allowed } = usePermission('users.read');
  const all = useAllPages(
    useListUsersInfinite(
      { limit: 200 },
      { query: { ...pageOptions, enabled: allowed === true, staleTime: 60_000 } },
    ),
  );
  return useMemo(() => new Map(all.items.map((user) => [user.id, user.displayName])), [all.items]);
};
