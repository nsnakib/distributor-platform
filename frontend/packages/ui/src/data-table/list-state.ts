import { useCallback, useMemo } from 'react';

export interface ListStateConfig {
  /** Names of the filter query parameters (besides `q` and `sort`), e.g. `['status', 'categoryId']`. */
  filters?: readonly string[];
  /** Sort applied when the URL has none; it is sent to the API but never written to the URL. */
  defaultSort?: string;
}

/** `[searchParams, setSearchParams]` as returned by react-router's `useSearchParams`. */
export type UrlParams = readonly [
  URLSearchParams,
  (next: URLSearchParams, options?: { replace?: boolean }) => void,
];

export interface ListState {
  q: string;
  /** Effective sort: the URL value or the default (`-name` = descending). */
  sort: string | undefined;
  filters: Readonly<Record<string, string>>;
  /** Query parameters for the API: only non-empty values. */
  query: Readonly<Record<string, string>>;
  hasFilters: boolean;
  setSearch: (q: string) => void;
  setSort: (sort: string | undefined) => void;
  setFilter: (name: string, value: string) => void;
  clear: () => void;
}

/**
 * Search, sort and filters of a list live in the URL (engineering standards §6, UX component
 * inventory: DataTable), so a filtered list can be bookmarked, shared and survives a reload.
 * Changing any of them replaces the history entry and starts again from the first page: the
 * cursor is not part of the URL and a query key change drops the loaded pages, so a cursor is
 * never reused with different filters (`400 INVALID_CURSOR`).
 */
export const useListState = (
  [params, setParams]: UrlParams,
  { filters: filterNames = [], defaultSort }: ListStateConfig = {},
): ListState => {
  const names = filterNames.join('|');
  const q = params.get('q') ?? '';
  const sortParam = params.get('sort') ?? '';
  const filterValues = filterNames.map((name) => params.get(name) ?? '');

  const patch = useCallback(
    (changes: Record<string, string>) => {
      const next = new URLSearchParams(params);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value);
        else next.delete(key);
      }
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const filterKey = filterValues.join('\u0000');
  const filters = useMemo(
    () =>
      Object.fromEntries(
        names ? names.split('|').map((name, index) => [name, filterValues[index] ?? '']) : [],
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filterKey encodes filterValues
    [names, filterKey],
  );
  const sort = sortParam || defaultSort;
  const query = useMemo(() => {
    const result: Record<string, string> = {};
    if (q) result.q = q;
    if (sort) result.sort = sort;
    for (const [name, value] of Object.entries(filters)) if (value) result[name] = value;
    return result;
  }, [q, sort, filters]);

  return {
    q,
    sort,
    filters,
    query,
    hasFilters: q !== '' || Object.values(filters).some((value) => value !== ''),
    setSearch: (next) => patch({ q: next }),
    setSort: (next) => patch({ sort: next ?? '' }),
    setFilter: (name, value) => patch({ [name]: value }),
    clear: () => patch({ q: '', ...Object.fromEntries(filterNames.map((name) => [name, ''])) }),
  };
};

/** Next sort when a column header is activated: none → ascending → descending → none. */
export const nextSort = (current: string | undefined, field: string): string | undefined => {
  if (current === field) return `-${field}`;
  if (current === `-${field}`) return undefined;
  return field;
};

export const sortDirection = (
  current: string | undefined,
  field: string,
): 'ascending' | 'descending' | 'none' => {
  if (current === field) return 'ascending';
  if (current === `-${field}`) return 'descending';
  return 'none';
};
