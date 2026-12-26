import { getProduct, useListProductsInfinite, type Product } from '@distributor/api-client';
import { Button, Field, Input, notifyError, useProblemHandler } from '@distributor/ui';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flattenPages, pageOptions } from '../../lib/pagination';
import { lineForProduct, type DraftLine } from './order-draft';

/**
 * Search-as-you-type for the order form (name, SKU or barcode). Choosing a product loads its
 * units (the list does not carry them) and hands a ready line to the form.
 */
export function OrderProductSearch({
  onAdd,
  disabled = false,
}: {
  onAdd: (line: DraftLine) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const handleProblem = useProblemHandler();
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => setQuery(text.trim()), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const results = useListProductsInfinite(
    { q: query, limit: 8, sort: 'name', status: 'ACTIVE' },
    { query: { ...pageOptions, enabled: query.length >= 2 } },
  );
  const items = flattenPages(results.data);

  const choose = async (summary: Product) => {
    setLoading(summary.id);
    try {
      const line = lineForProduct((await getProduct(summary.id)).data);
      if (!line) {
        notifyError(t('orders.create.noUnits'));
        return;
      }
      onAdd(line);
      setText('');
      setQuery('');
    } catch (error) {
      handleProblem(error);
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="grid gap-2">
      <Field label={t('orders.create.addProduct')}>
        {(control) => (
          <Input
            {...control}
            type="search"
            value={text}
            disabled={disabled}
            placeholder={t('picker.productPlaceholder')}
            onChange={(event) => setText(event.target.value)}
          />
        )}
      </Field>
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
                    className="h-auto min-h-11 w-full justify-start py-1 text-start whitespace-normal"
                    loading={loading === product.id}
                    disabled={disabled || loading !== null}
                    onClick={() => void choose(product)}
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
    </div>
  );
}
