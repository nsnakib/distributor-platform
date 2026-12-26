import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { breakdownBase } from './quantity';
import { useProductInfo } from './use-product-info';

/** SKU and name of a product, or a dash while unknown. */
export function ProductLabel({ productId }: { productId: string }) {
  const product = useProductInfo(productId);
  if (!product.data) return <span className="text-muted-foreground">—</span>;
  return (
    <span>
      <span dir="ltr" className="text-muted-foreground">
        {product.data.sku}
      </span>{' '}
      <span className="font-medium">{product.data.name}</span>
    </span>
  );
}

/** A quantity in base units, optionally with its sign (`+12`, `−5`). */
export function BaseQuantity({ value, signed = false }: { value: number; signed?: boolean }) {
  const formatters = useFormatters();
  return (
    <span dir="ltr" className="tabular-nums">
      {formatters.number(value, signed ? { signDisplay: 'exceptZero' } : undefined)}
    </span>
  );
}

/**
 * "5 CASE + 10 PCS" for a quantity in base units, from the unit factors of the product. Nothing is
 * rendered while the units load or when the product has only its base unit.
 */
export function QuantityBreakdown({
  productId,
  quantityBase,
}: {
  productId: string;
  quantityBase: number;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const product = useProductInfo(productId);
  if (!product.data?.units) return null;
  const breakdown = breakdownBase(quantityBase, product.data.units);
  if (!breakdown) return null;
  const text = breakdown.parts
    .map((part) => `${formatters.number(part.count)} ${part.unitName}`)
    .join(' + ');
  return (
    <span dir="ltr" className="text-sm text-muted-foreground" title={t('stock.breakdownHint')}>
      {breakdown.negative ? '−' : ''}
      {text}
    </span>
  );
}

/** A timestamp in the tenant's time zone and the user's language. */
export function DateTimeText({ value }: { value: string }) {
  const formatters = useFormatters();
  return <span>{formatters.dateTime(value)}</span>;
}
