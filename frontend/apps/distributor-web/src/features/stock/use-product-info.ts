import { useGetProduct, type Product } from '@distributor/api-client';
import { usePermission } from '../../auth/use-permission';

/**
 * One product (with its units) by id. The stock endpoints carry only product ids, so names and unit
 * factors come from `GET /products/{id}`; identical ids share one cached request.
 */
export const useProductInfo = (productId: string | undefined) => {
  const { allowed } = usePermission('catalogue.read');
  return useGetProduct<Product>(productId ?? '', {
    query: {
      select: (response) => response.data,
      enabled: allowed === true && productId !== undefined && productId !== '',
      staleTime: 5 * 60_000,
    },
  });
};
