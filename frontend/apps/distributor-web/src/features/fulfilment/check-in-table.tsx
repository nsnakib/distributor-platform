import type { TripCheckInExpected } from '@distributor/api-client';
import { Badge, Button, Input } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';
import { BaseQuantity, QuantityBreakdown } from '../stock/product-info';
import { reasonChips, varianceKind, varianceOf } from './check-in-logic';

/** "−5 short", "+2 over", "Matches": colour plus words, never colour alone. */
export function VarianceText({ variance }: { variance: number | null }) {
  const { t } = useTranslation();
  const kind = varianceKind(variance);
  if (variance === null) return <span className="text-muted-foreground">—</span>;
  return (
    <span
      data-variance={kind}
      className={kind === 'match' ? 'text-success' : 'font-semibold text-destructive'}
    >
      <BaseQuantity value={variance} signed />{' '}
      <span className="text-xs">{t(`trips.checkIn.variance.${kind}`)}</span>
    </span>
  );
}

function ReasonChips({ row }: { row: TripCheckInExpected }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const chips = reasonChips(row);
  if (chips.length === 0) return null;
  return (
    <ul className="mt-1 flex flex-wrap gap-1" aria-label={t('trips.checkIn.causes')}>
      {chips.map(([reason, quantity]) => (
        <li key={reason}>
          <Badge variant="outline">
            {t(`trips.checkIn.reason.${reason}`, { defaultValue: reason })}{' '}
            <span dir="ltr">{formatters.number(quantity)}</span>
          </Badge>
        </li>
      ))}
    </ul>
  );
}

/**
 * The expected-goods table. The count box starts empty: the manager must count. Without `onChange`
 * the table is read only and shows the counted quantity from the sheet.
 */
export function CheckInTable({
  rows,
  counts,
  missing,
  onChange,
}: {
  rows: readonly TripCheckInExpected[];
  counts: Readonly<Record<string, string>>;
  missing: ReadonlySet<string>;
  onChange?: (productId: string, text: string) => void;
}) {
  const { t } = useTranslation();
  const headers = ['product', 'expected', 'counted', 'difference'] as const;
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-sm">
        <caption className="sr-only">{t('trips.checkIn.expectedTitle')}</caption>
        <thead className="bg-muted/50">
          <tr>
            {headers.map((name) => (
              <th
                key={name}
                scope="col"
                className={`px-3 py-2 font-medium ${name === 'product' ? 'text-start' : 'text-end'}`}
              >
                {t(`trips.checkIn.columns.${name}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const isMissing = missing.has(row.productId);
            const typed = counts[row.productId] ?? '';
            const variance = onChange ? varianceOf(row.expectedBackBase, typed) : row.varianceBase;
            return (
              <tr
                key={row.productId}
                data-missing={isMissing ? 'true' : undefined}
                className={`border-t align-top ${isMissing ? 'bg-destructive/5' : ''}`}
              >
                <td className="px-3 py-2">
                  <span className="font-medium">{row.productName}</span>
                  <span dir="ltr" className="block text-xs text-muted-foreground">
                    {row.sku}
                  </span>
                  <ReasonChips row={row} />
                </td>
                <td className="px-3 py-2 text-end">
                  <BaseQuantity value={row.expectedBackBase} />{' '}
                  <span className="text-muted-foreground">{row.baseUnit}</span>
                  <span className="block">
                    <QuantityBreakdown
                      productId={row.productId}
                      quantityBase={row.expectedBackBase}
                    />
                  </span>
                </td>
                <td className="px-3 py-2 text-end">
                  {onChange ? (
                    <div className="grid justify-items-end gap-1">
                      <Input
                        inputMode="numeric"
                        dir="ltr"
                        value={typed}
                        aria-label={t('trips.checkIn.countedFor', { name: row.productName })}
                        aria-invalid={isMissing ? true : undefined}
                        onChange={(event) => onChange(row.productId, event.target.value)}
                        className="w-28 text-end"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={t('trips.checkIn.matchesFor', { name: row.productName })}
                        onClick={() => onChange(row.productId, String(row.expectedBackBase))}
                      >
                        {t('trips.checkIn.matches')}
                      </Button>
                      {isMissing ? (
                        <span className="text-xs font-medium text-destructive">
                          {t('trips.checkIn.needCount')}
                        </span>
                      ) : null}
                    </div>
                  ) : row.countedBase === null ? (
                    '—'
                  ) : (
                    <BaseQuantity value={row.countedBase} />
                  )}
                </td>
                <td className="px-3 py-2 text-end">
                  <VarianceText variance={variance} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
