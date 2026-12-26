import {
  useGetPortalCatalogueInfinite,
  useListPortalCategories,
  type PortalCategory,
} from '@distributor/api-client';
import { Button, EmptyState, Input, PageSkeleton } from '@distributor/ui';
import { Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { CartAlert } from '../cart/cart-alert';
import { useCart } from '../cart/use-cart';
import { ProductCard } from './product-card';

const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

/** Chips for the top level and, once one is chosen, for its children. */
const visibleChips = (tree: PortalCategory[], selected: string) => {
  const parent =
    tree.find((category) => category.id === selected) ??
    tree.find((category) => category.children.some((child) => child.id === selected));
  return { top: tree, children: parent?.children ?? [] };
};

/** RP-CAT-01: search (debounced, kept in the URL), category chips, product cards. */
export function CataloguePage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const categoryId = params.get('category') ?? '';
  const [search, setSearch] = useState(q);
  const cart = useCart();

  // Typing updates the URL after a short pause, so every keystroke is not a request.
  useEffect(() => {
    if (search.trim() === q) return undefined;
    const id = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (search.trim()) next.set('q', search.trim());
      else next.delete('q');
      setParams(next, { replace: true });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [search, q, params, setParams]);

  const setCategory = (id: string) => {
    const next = new URLSearchParams(params);
    if (id) next.set('category', id);
    else next.delete('category');
    setParams(next, { replace: true });
  };

  const categories = useListPortalCategories({
    query: { select: (response) => response.data.items },
  });
  const products = useGetPortalCatalogueInfinite(
    {
      limit: PAGE_SIZE,
      ...(q ? { q } : {}),
      ...(categoryId ? { categoryId } : {}),
    },
    { query: pageOptions },
  );
  const rows = flattenPages(products.data);
  const chips = visibleChips(categories.data ?? [], categoryId);
  const filtered = Boolean(q || categoryId);

  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.catalogue.title')}</h1>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          setSearch((value) => value.trim());
        }}
        className="relative"
      >
        <label htmlFor="catalogue-search" className="sr-only">
          {t('portal.catalogue.searchLabel')}
        </label>
        <Search
          className="pointer-events-none absolute start-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          id="catalogue-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          className="h-12 ps-10 pe-10 text-base"
          placeholder={t('portal.catalogue.searchPlaceholder')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        {search ? (
          <button
            type="button"
            className="absolute end-1 top-1/2 flex size-11 -translate-y-1/2 items-center justify-center text-muted-foreground"
            aria-label={t('portal.catalogue.clearSearch')}
            onClick={() => setSearch('')}
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        ) : null}
      </form>

      {chips.top.length > 0 ? (
        <div className="grid gap-2">
          <Chips
            label={t('portal.catalogue.categories')}
            items={chips.top}
            selected={categoryId}
            onSelect={setCategory}
            allLabel={t('portal.catalogue.allCategories')}
            parentOf={categoryId}
          />
          {chips.children.length > 0 ? (
            <Chips
              label={t('portal.catalogue.subcategories')}
              items={chips.children}
              selected={categoryId}
              onSelect={setCategory}
              parentOf=""
            />
          ) : null}
        </div>
      ) : null}

      <CartAlert error={cart.error} onDismiss={cart.dismissError} />

      <div aria-live="polite" className="sr-only">
        {products.isSuccess ? t('portal.catalogue.resultCount', { count: rows.length }) : ''}
      </div>

      {products.isPending ? (
        products.fetchStatus === 'paused' ? (
          <OfflineState onRetry={() => void products.refetch()} />
        ) : (
          <PageSkeleton rows={4} />
        )
      ) : products.isError ? (
        <QueryError error={products.error} onRetry={() => void products.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={filtered ? t('portal.catalogue.noMatches') : t('portal.catalogue.empty')}
          description={filtered ? t('portal.catalogue.noMatchesBody') : undefined}
          action={
            filtered ? (
              <Button
                variant="outline"
                size="touch"
                onClick={() => {
                  setSearch('');
                  setParams(new URLSearchParams(), { replace: true });
                }}
              >
                {t('common.clearFilters')}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <ul className="grid gap-3">
          {rows.map((product) => (
            <li key={product.id}>
              <ProductCard product={product} />
            </li>
          ))}
        </ul>
      )}

      {products.hasNextPage ? (
        <Button
          type="button"
          variant="outline"
          size="touch"
          loading={products.isFetchingNextPage}
          onClick={() => void products.fetchNextPage()}
        >
          {t('common.loadMore')}
        </Button>
      ) : null}

      {cart.cart && cart.cart.itemCount > 0 ? (
        <Button asChild size="touch" className="sticky bottom-20 shadow-lg">
          <Link to="/cart">{t('portal.catalogue.viewCart', { count: cart.cart.itemCount })}</Link>
        </Button>
      ) : null}
    </div>
  );
}

function Chips({
  label,
  items,
  selected,
  onSelect,
  allLabel,
  parentOf,
}: {
  label: string;
  items: PortalCategory[];
  selected: string;
  onSelect: (id: string) => void;
  allLabel?: string;
  parentOf: string;
}) {
  const chip = (id: string, text: string, pressed: boolean) => (
    <li key={id || 'all'}>
      <button
        type="button"
        aria-pressed={pressed}
        onClick={() => onSelect(id)}
        className={`min-h-11 rounded-full border px-4 text-sm font-medium whitespace-nowrap ${
          pressed ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'
        }`}
      >
        {text}
      </button>
    </li>
  );
  return (
    <ul aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
      {allLabel ? chip('', allLabel, parentOf === '') : null}
      {items.map((category) =>
        chip(
          category.id,
          category.name,
          selected === category.id ||
            (allLabel !== undefined && category.children.some((child) => child.id === selected)),
        ),
      )}
    </ul>
  );
}
