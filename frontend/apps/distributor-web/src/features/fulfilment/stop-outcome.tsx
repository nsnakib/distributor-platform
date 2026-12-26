import { useGetDelivery, type Delivery } from '@distributor/api-client';
import { Alert, Button, Skeleton, useErrorMessage } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BaseQuantity, DateTimeText } from '../stock/product-info';

/**
 * What happened at one stop: invoice, recipient and per-line outcomes. Loaded only when the stop
 * is expanded (`GET /deliveries/{id}`), so a long trip does not fetch every delivery.
 */
export function StopOutcome({ deliveryId }: { deliveryId: string }) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const formatters = useFormatters();
  const [open, setOpen] = useState(false);
  const delivery = useGetDelivery<Delivery>(deliveryId, {
    query: { enabled: open, select: (response) => response.data },
  });
  const data = delivery.data;
  return (
    <div className="grid gap-3 border-t pt-3">
      <Button
        variant="ghost"
        size="sm"
        className="w-fit"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? <ChevronUp aria-hidden="true" /> : <ChevronDown aria-hidden="true" />}
        {open ? t('trips.outcome.hide') : t('trips.outcome.show')}
      </Button>
      {open && delivery.isPending ? <Skeleton className="h-16 w-full" /> : null}
      {open && delivery.isError ? (
        <Alert variant="destructive">{describe(delivery.error)}</Alert>
      ) : null}
      {open && data ? (
        <div className="grid gap-3 text-sm">
          <dl className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.invoice ? (
              <div className="grid gap-0.5">
                <dt className="text-muted-foreground">{t('trips.outcome.invoice')}</dt>
                <dd className="font-medium">
                  <span dir="ltr">{data.invoice.invoiceNo}</span> ·{' '}
                  <span dir="ltr">
                    {formatters.money(
                      data.invoice.amount.amountMinor,
                      data.invoice.amount.currency,
                    )}
                  </span>
                </dd>
              </div>
            ) : null}
            {data.failureReason ? (
              <div className="grid gap-0.5">
                <dt className="text-muted-foreground">{t('trips.outcome.failureReason')}</dt>
                <dd className="font-medium">{t(`trips.outcome.failure.${data.failureReason}`)}</dd>
              </div>
            ) : null}
            {data.recipientName ? (
              <div className="grid gap-0.5">
                <dt className="text-muted-foreground">{t('trips.outcome.receivedBy')}</dt>
                <dd className="font-medium">{data.recipientName}</dd>
              </div>
            ) : null}
            {data.occurredAt ? (
              <div className="grid gap-0.5">
                <dt className="text-muted-foreground">{t('trips.outcome.at')}</dt>
                <dd className="font-medium">
                  <DateTimeText value={data.occurredAt} />
                </dd>
              </div>
            ) : null}
          </dl>
          {data.lines.length > 0 ? (
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full">
                <caption className="sr-only">{t('trips.outcome.linesTitle')}</caption>
                <thead className="bg-muted/50">
                  <tr>
                    {(['product', 'loaded', 'delivered', 'notDelivered', 'returned'] as const).map(
                      (name) => (
                        <th
                          key={name}
                          scope="col"
                          className={`px-3 py-2 font-medium ${name === 'product' ? 'text-start' : 'text-end'}`}
                        >
                          {t(`trips.outcome.columns.${name}`)}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {data.lines.map((line) => (
                    <tr key={line.orderLineId} className="border-t">
                      <td className="px-3 py-2 font-medium">{line.productName}</td>
                      <td className="px-3 py-2 text-end">
                        <BaseQuantity value={line.dispatchedBase} />
                      </td>
                      <td className="px-3 py-2 text-end">
                        {line.deliveredBase === null ? (
                          '—'
                        ) : (
                          <BaseQuantity value={line.deliveredBase} />
                        )}
                      </td>
                      <td className="px-3 py-2 text-end">
                        {line.undeliveredBase === null || line.undeliveredBase === 0 ? (
                          '—'
                        ) : (
                          <>
                            <BaseQuantity value={line.undeliveredBase} />
                            {line.undeliveredReason ? (
                              <span className="block text-xs text-muted-foreground">
                                {t(`trips.checkIn.reason.${line.undeliveredReason}`)}
                              </span>
                            ) : null}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-2 text-end">
                        {line.returnedBase === null ? (
                          '—'
                        ) : (
                          <BaseQuantity value={line.returnedBase} />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
