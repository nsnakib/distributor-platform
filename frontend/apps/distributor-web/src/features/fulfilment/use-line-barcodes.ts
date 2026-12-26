import { useGetProductQueryOptions, type Product } from '@distributor/api-client';
import { useQueries } from '@tanstack/react-query';
import { usePermission } from '../../auth/use-permission';

/** Builds query options (the name only follows the generated naming); it is not a hook. */
const productQuery = useGetProductQueryOptions;

interface ProductCodes {
  productId: string;
  codes: string[];
}

const codesOf = (product: Product): ProductCodes => ({
  productId: product.id,
  codes: [product.barcode, ...(product.units ?? []).map((unit) => unit.barcode)].filter(
    (code): code is string => typeof code === 'string' && code !== '',
  ),
});

const byProduct = (results: readonly { data: ProductCodes | undefined }[]) =>
  new Map(
    results.flatMap((result) => (result.data ? [[result.data.productId, result.data.codes]] : [])),
  );

/**
 * Barcodes of the products on a pick task (the product's own and those of its units), by product
 * id. The lookups are the ones the quantity breakdown makes anyway, so they come from the cache.
 * Needs `catalogue.read`; without it scanning still matches the SKU.
 */
export const useLineBarcodes = (productIds: readonly string[]): ReadonlyMap<string, string[]> => {
  const { allowed } = usePermission('catalogue.read');
  return useQueries({
    queries: [...new Set(productIds)].map((id) =>
      productQuery<ProductCodes>(id, {
        query: {
          select: (response) => codesOf(response.data),
          enabled: allowed === true,
          staleTime: 5 * 60_000,
        },
      }),
    ),
    combine: byProduct,
  });
};
