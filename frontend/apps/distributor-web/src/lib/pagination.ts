import type { InfiniteData } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ApiError } from '@distributor/api-client';

interface Page<T> {
  data: { items: T[]; nextCursor: string | null };
}

/**
 * Options every generated `useXxxInfinite` list hook needs: the first page has no cursor, the next
 * one is the previous page's `nextCursor` (API design 5.3).
 */
export const pageOptions = {
  initialPageParam: undefined,
  getNextPageParam: (last: { data: { nextCursor: string | null } }): string | undefined =>
    last.data.nextCursor ?? undefined,
} as const;

/** Rows of every loaded page, in order. */
export const flattenPages = <T>(data: InfiniteData<Page<T>> | undefined): T[] =>
  data?.pages.flatMap((page) => page.data.items) ?? [];

/** What `useAllPages` needs from a generated infinite list hook. */
interface ListQuery<T> {
  data: InfiniteData<Page<T>> | undefined;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  isPending: boolean;
  isError: boolean;
  error: ApiError | null;
}

/**
 * Load every page of a list (lookups for selects, the category tree). Use only for small
 * reference lists; screens with many rows use "Load more".
 */
export const useAllPages = <T>(
  query: ListQuery<T>,
): { items: T[]; isLoading: boolean; isError: boolean; error: ApiError | null } => {
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isError } = query;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isError, fetchNextPage]);
  return {
    items: flattenPages(query.data),
    isLoading: query.isPending || (hasNextPage && !isError),
    isError,
    error: query.error,
  };
};

/**
 * A JSON Merge Patch body built from changed fields. The generated patch types are unions that
 * require at least one property (`minProperties: 1`), which TypeScript cannot check on an object
 * assembled field by field; the form hook guarantees at least one changed field.
 */
export const mergePatch = <T>(patch: Record<string, unknown>): T => patch as T;
