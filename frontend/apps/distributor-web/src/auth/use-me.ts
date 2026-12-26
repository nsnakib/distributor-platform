import { useGetMe, type Me } from '@distributor/api-client';
import { useSession } from '@distributor/api-client/react';

/** `GET /me`: roles, permissions and tenant summary for the signed-in staff user. */
export const useMe = () => {
  const { status } = useSession();
  return useGetMe<Me>({
    query: {
      enabled: status === 'authenticated',
      staleTime: 5 * 60_000,
      select: (response) => response.data,
    },
  });
};
