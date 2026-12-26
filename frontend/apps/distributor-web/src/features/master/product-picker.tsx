import { useListProductsInfinite, type Product } from '@distributor/api-client';
import { Button, Input, Label } from '@distributor/ui';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flattenPages, pageOptions } from '../../lib/pagination';

export interface PickedProduct {
  id: string;
  sku: string;
  name: string;
}

/**
 * Search-as-you-type product chooser (name, SKU or barcode). Shows the first matches as buttons;
 * the chosen product is shown with a "Change" button. Searches after 300 ms of silence.
 */
export function ProductPicker({
  label,
  value,
  onChange,
  disabled = false,
  error,
}: {
  label: string;
  value: PickedProduct | null;
  onChange: (product: PickedProduct | null) => void;
  disabled?: boolean;
  error?: string | undefined;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const results = useListProductsInfinite(
    { q: query, limit: 8, sort: 'name' },
    { query: { ...pageOptions, enabled: !value && query.length >= 2 } },
  );
  const items: Product[] = flattenPages(results.data);

  if (value) {
    return (
      <div className="grid gap-2">
        <span className="text-sm font-medium">{label}</span>
        <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
          <span>
            <span dir="ltr" className="text-muted-foreground">
              {value.sku}
            </span>{' '}
            {value.name}
          </span>
          {disabled ? null : (
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
              {t('picker.change')}
            </Button>
          )}
        </div>
        {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="search"
        value={text}
        placeholder={t('picker.productPlaceholder')}
        aria-invalid={error ? true : undefined}
        disabled={disabled}
        onChange={(event) => setText(event.target.value)}
      />
      {query.length >= 2 ? (
        <div aria-live="polite">
          {results.isPending ? (
            <p className="text-sm text-muted-foreground">{t('common.loading')}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('picker.noResults')}</p>
          ) : (
            <ul className="grid gap-1" aria-label={t('picker.results')}>
              {items.map((product) => (
                <li key={product.id}>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-auto min-h-9 w-full justify-start py-1 text-start whitespace-normal"
                    onClick={() =>
                      onChange({ id: product.id, sku: product.sku, name: product.name })
                    }
                  >
                    <span dir="ltr" className="text-muted-foreground">
                      {product.sku}
                    </span>
                    {product.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {error ? <p className="text-sm font-medium text-destructive">{error}</p> : null}
    </div>
  );
}
