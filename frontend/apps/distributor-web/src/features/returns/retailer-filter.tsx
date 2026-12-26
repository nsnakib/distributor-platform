import { useGetRetailer, useListRetailersInfinite, type Retailer } from '@distributor/api-client';
import { Input, Label, NativeSelect } from '@distributor/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '../../auth/use-permission';
import { flattenPages, pageOptions } from '../../lib/pagination';

/**
 * Retailer filter of a list: type to search, then pick from the matches. The retailer in the URL is
 * always shown (looked up by id) so a shared link reads correctly. Needs `retailers.read`.
 */
export function RetailerFilter({
  value,
  onChange,
}: {
  value: string;
  onChange: (retailerId: string) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { allowed } = usePermission('retailers.read');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const enabled = allowed === true;
  const matches = useListRetailersInfinite(
    { limit: 20, sort: 'name', ...(search ? { q: search } : {}) },
    { query: { ...pageOptions, enabled, staleTime: 60_000 } },
  );
  const selected = useGetRetailer<Retailer>(value, {
    query: { select: (response) => response.data, enabled: enabled && value !== '' },
  });
  if (!enabled) return null;

  const options: Retailer[] = flattenPages(matches.data);
  const current = selected.data;
  const listed = current ? options.some((retailer) => retailer.id === current.id) : true;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={`${id}-search`}>{t('returns.filters.retailerSearch')}</Label>
      <Input
        id={`${id}-search`}
        type="search"
        maxLength={100}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <Label htmlFor={id} className="sr-only">
        {t('returns.filters.retailer')}
      </Label>
      <NativeSelect id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">{t('returns.filters.allRetailers')}</option>
        {current && !listed ? <option value={current.id}>{current.name}</option> : null}
        {options.map((retailer) => (
          <option key={retailer.id} value={retailer.id}>
            {retailer.name}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
