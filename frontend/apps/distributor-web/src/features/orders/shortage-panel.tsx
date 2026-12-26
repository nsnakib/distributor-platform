import { Alert, Button } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { PackageMinus } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ShortView } from './stock-shortage';

/**
 * FE-3.03: the lines that could not be reserved (`422 STOCK_INSUFFICIENT`, no backorders) with
 * "Reduce to available". After the reduction the same panel offers the retry.
 */
export function ShortagePanel({
  views,
  canReduce,
  reduced,
  busy,
  onReduce,
  onRetry,
  retryLabel,
  retryDisabled = false,
}: {
  views: readonly ShortView[];
  /** Whether the user may change quantities (edit allowed and `orders.create`). */
  canReduce: boolean;
  /** Quantities were reduced; the next step is to try again. */
  reduced: boolean;
  busy: boolean;
  onReduce: () => void;
  onRetry: () => void;
  retryLabel: string;
  retryDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const text = (units: number, unitName: string | null) =>
    unitName === null
      ? t('orders.shortage.baseUnits', { n: formatters.number(units) })
      : `${formatters.number(units)} ${unitName}`;
  return (
    <Alert variant="destructive" title={t('orders.shortage.title')}>
      <p>{reduced ? t('orders.shortage.reducedBody') : t('orders.shortage.body')}</p>
      {views.length > 0 ? (
        <ul className="mt-2 grid gap-1" aria-label={t('orders.shortage.lines')}>
          {views.map((view) => (
            <li
              key={view.key}
              className="rounded-md border bg-background px-3 py-2 text-foreground"
            >
              <span className="font-medium">{view.name}</span>
              <span className="block text-sm text-muted-foreground">
                {t('orders.shortage.line', {
                  ordered: text(view.ordered, view.unitName),
                  available: text(view.availableUnits, view.unitName),
                })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {reduced ? (
          <Button onClick={onRetry} disabled={retryDisabled} loading={busy}>
            {retryLabel}
          </Button>
        ) : canReduce ? (
          <Button variant="outline" onClick={onReduce} loading={busy}>
            <PackageMinus aria-hidden="true" />
            {t('orders.shortage.reduce')}
          </Button>
        ) : null}
      </div>
    </Alert>
  );
}
