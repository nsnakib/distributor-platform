import { useGetRetailer, useListRetailersInfinite, type Retailer } from '@distributor/api-client';
import { Field, Input, NativeSelect } from '@distributor/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { usePermission } from '../../auth/use-permission';
import { flattenPages, pageOptions } from '../../lib/pagination';

/**
 * Required retailer choice inside a dialog: type to search, then pick from the matches. The
 * chosen retailer stays in the list even when a new search no longer matches it.
 */
export function RetailerSelect({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: string;
  onChange: (retailerId: string) => void;
  error?: string | undefined;
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSearch(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const matches = useListRetailersInfinite(
    { limit: 20, sort: 'name', ...(search ? { q: search } : {}) },
    { query: { ...pageOptions, staleTime: 30_000 } },
  );
  const selected = useGetRetailer<Retailer>(value, {
    query: { select: (response) => response.data, enabled: value !== '' },
  });
  const options: Retailer[] = flattenPages(matches.data);
  const current = selected.data;
  const listed = current ? options.some((retailer) => retailer.id === current.id) : true;
  return (
    <div className="grid gap-3">
      <div className="grid gap-2">
        <label htmlFor={searchId} className="text-sm font-medium">
          {t('receivables.retailerSelect.search')}
        </label>
        <Input
          id={searchId}
          type="search"
          maxLength={100}
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
      </div>
      <Field label={label} error={error}>
        {(control) => (
          <NativeSelect
            {...control}
            value={value}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="">{t('receivables.retailerSelect.choose')}</option>
            {current && !listed ? <option value={current.id}>{current.name}</option> : null}
            {options.map((retailer) => (
              <option key={retailer.id} value={retailer.id}>
                {retailer.code} · {retailer.name}
              </option>
            ))}
          </NativeSelect>
        )}
      </Field>
    </div>
  );
}

/**
 * The retailer's name for an id (list rows carry only the id). Looked up once per id and cached;
 * needs `retailers.read`, otherwise a neutral label is shown.
 */
export function RetailerName({ retailerId, link = true }: { retailerId: string; link?: boolean }) {
  const { t } = useTranslation();
  const { allowed } = usePermission('retailers.read');
  const retailer = useGetRetailer<Retailer>(retailerId, {
    query: {
      select: (response) => response.data,
      enabled: allowed === true,
      staleTime: 5 * 60_000,
    },
  });
  const name = retailer.data?.name ?? (allowed === false ? t('receivables.retailer') : '…');
  return link ? (
    <Link
      to={`/receivables/balances/${retailerId}`}
      className="text-primary underline-offset-4 hover:underline"
    >
      {name}
    </Link>
  ) : (
    <>{name}</>
  );
}
