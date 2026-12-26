import { useListUsersInfinite } from '@distributor/api-client';
import { useMemo } from 'react';
import { usePermission } from '../../auth/use-permission';
import { pageOptions, useAllPages } from '../../lib/pagination';

/**
 * Active staff as select options (assign a pick task, choose a driver). Needs `users.read`;
 * `canRead` is false for people without it, so the form can explain why the list is empty.
 */
export const useActiveStaff = (enabled = true) => {
  const { allowed } = usePermission('users.read');
  const all = useAllPages(
    useListUsersInfinite(
      { status: ['ACTIVE'], limit: 200 },
      { query: { ...pageOptions, enabled: enabled && allowed === true, staleTime: 60_000 } },
    ),
  );
  const options = useMemo(
    () => all.items.map((user) => ({ value: user.id, label: user.displayName })),
    [all.items],
  );
  return { options, isLoading: all.isLoading, canRead: allowed !== false };
};
