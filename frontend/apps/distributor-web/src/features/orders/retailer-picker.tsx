import { useListRetailersInfinite, type Retailer } from '@distributor/api-client';
import { Button, Field, Input, NativeSelect } from '@distributor/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { useRouteLookup } from '../master/lookups';
import type { DraftRetailer } from './order-draft';

/**
 * FE-3.02: the retailer is found through its route (a sales rep walks a route) and optionally
 * narrowed by a search. The retailer list is scoped by the server to the caller's routes.
 */
export function RetailerPicker({
  routeId,
  retailer,
  onRouteChange,
  onChange,
  error,
}: {
  routeId: string;
  retailer: DraftRetailer | null;
  onRouteChange: (routeId: string) => void;
  onChange: (retailer: DraftRetailer | null, routeId: string) => void;
  error?: string | undefined;
}) {
  const { t } = useTranslation();
  const routes = useRouteLookup();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const hasRoutes = routes.items.length > 0;
  const enabled = !retailer && (routeId !== '' || search.length >= 2 || !hasRoutes);
  const results = useListRetailersInfinite(
    {
      limit: 20,
      status: 'ACTIVE',
      sort: 'name',
      ...(routeId ? { routeId } : {}),
      ...(search ? { q: search } : {}),
    },
    { query: { ...pageOptions, enabled } },
  );
  const items: Retailer[] = flattenPages(results.data);

  if (retailer) {
    return (
      <div className="grid gap-2">
        <span className="text-sm font-medium">{t('orders.create.retailer')}</span>
        <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
          <span>
            <span dir="ltr" className="text-muted-foreground">
              {retailer.code}
            </span>{' '}
            {retailer.name}
          </span>
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null, routeId)}>
            {t('picker.change')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {hasRoutes ? (
        <Field label={t('orders.create.route')}>
          {(control) => (
            <NativeSelect
              {...control}
              value={routeId}
              onChange={(event) => onRouteChange(event.target.value)}
            >
              <option value="">{t('orders.create.chooseRoute')}</option>
              {routes.items.map((route) => (
                <option key={route.id} value={route.id}>
                  {route.name}
                </option>
              ))}
            </NativeSelect>
          )}
        </Field>
      ) : null}
      <Field label={t('orders.create.retailer')} error={error}>
        {(control) => (
          <Input
            {...control}
            type="search"
            value={text}
            placeholder={t('orders.create.retailerPlaceholder')}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
      {enabled ? (
        <div aria-live="polite">
          {results.isPending ? (
            <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('orders.create.noRetailers')}</p>
          ) : (
            <ul className="grid gap-1" aria-label={t('orders.create.retailerResults')}>
              {items.map((item) => (
                <li key={item.id}>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-auto min-h-11 w-full justify-start py-1 text-start whitespace-normal"
                    onClick={() =>
                      onChange({ id: item.id, code: item.code, name: item.name }, item.routeId)
                    }
                  >
                    <span dir="ltr" className="text-muted-foreground">
                      {item.code}
                    </span>
                    {item.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {results.hasNextPage ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={results.isFetchingNextPage}
              onClick={() => void results.fetchNextPage()}
            >
              {t('common.loadMore')}
            </Button>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t('orders.create.pickRouteHint')}</p>
      )}
    </div>
  );
}
