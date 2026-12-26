import type { Order } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useTranslation } from 'react-i18next';

/** Lines and totals of an order. Money comes from the server in minor units; nothing is computed here. */
export function OrderLinesTable({ order }: { order: Order }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const money = (value: { amountMinor: number; currency: string }) =>
    formatters.money(value.amountMinor, value.currency);
  const headers = ['product', 'quantity', 'unitPrice', 'discount', 'net', 'tax'] as const;
  return (
    <div className="grid gap-4">
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('orders.lines.title')}</caption>
          <thead className="bg-muted/50">
            <tr>
              {headers.map((name) => (
                <th
                  key={name}
                  scope="col"
                  className={`px-3 py-2 font-medium ${name === 'product' ? 'text-start' : 'text-end'}`}
                >
                  {t(`orders.lines.${name}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.lines.map((line) => {
              const discount = line.ruleDiscount.amountMinor + line.manualDiscount.amountMinor;
              return (
                <tr key={line.id} className="border-t align-top">
                  <td className="px-3 py-2">
                    <span className="font-medium">{line.productName}</span>
                    <span dir="ltr" className="block text-xs text-muted-foreground">
                      {line.sku}
                    </span>
                    {line.isFree ? (
                      <Badge variant="success" className="mt-1">
                        {t('orders.lines.free')}
                      </Badge>
                    ) : null}
                    {line.discountRule ? (
                      <span className="block text-xs text-muted-foreground">
                        {line.discountRule.name}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {formatters.number(line.quantity)} {line.unitName}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {money(line.unitPrice)}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {discount > 0
                      ? money({ amountMinor: discount, currency: line.netAmount.currency })
                      : '—'}
                    {line.manualDiscountBps > 0 ? (
                      <span className="block text-xs text-muted-foreground">
                        {t('orders.lines.manual', {
                          percent: formatters.percentFromBps(line.manualDiscountBps),
                        })}
                      </span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-end font-medium" dir="ltr">
                    {money(line.netAmount)}
                  </td>
                  <td className="px-3 py-2 text-end" dir="ltr">
                    {money(line.taxAmount)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <dl className="ms-auto grid w-full max-w-xs gap-1 text-sm">
        {(
          [
            ['gross', order.grossTotal],
            ['discount', order.discountTotal],
            ['tax', order.taxTotal],
          ] as const
        ).map(([name, value]) => (
          <div key={name} className="flex justify-between gap-4">
            <dt className="text-muted-foreground">{t(`orders.totals.${name}`)}</dt>
            <dd dir="ltr">{money(value)}</dd>
          </div>
        ))}
        <div className="flex justify-between gap-4 border-t pt-1 text-base font-semibold">
          <dt>{t('orders.totals.total')}</dt>
          <dd dir="ltr">{money(order.total)}</dd>
        </div>
        <p className="text-xs text-muted-foreground">
          {order.pricesIncludeTax ? t('orders.totals.taxIncluded') : t('orders.totals.taxExtra')}
        </p>
      </dl>
    </div>
  );
}
