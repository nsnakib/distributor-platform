import { ApiError, useListPortalInvoicesInfinite } from '@distributor/api-client';
import { Button, Card, CardContent, EmptyState, PageSkeleton } from '@distributor/ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { flattenPages, pageOptions } from '../../lib/pagination';

/** Delivery invoices (INVOICE ledger entries); the whole area is absent when balances are hidden. */
export function InvoicesPage() {
  const { t } = useTranslation();
  const display = useDisplay();
  const query = useListPortalInvoicesInfinite({ limit: 20 }, { query: pageOptions });
  const rows = flattenPages(query.data);
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.invoices.title')}</h1>
      {query.isPending ? (
        query.fetchStatus === 'paused' ? (
          <OfflineState onRetry={() => void query.refetch()} />
        ) : (
          <PageSkeleton rows={3} />
        )
      ) : query.isError ? (
        query.error instanceof ApiError && query.error.status === 404 ? (
          <EmptyState title={t('portal.account.hiddenTitle')} />
        ) : (
          <QueryError error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : rows.length === 0 ? (
        <EmptyState
          title={t('portal.invoices.empty')}
          description={t('portal.invoices.emptyBody')}
        />
      ) : (
        <ul className="grid gap-3">
          {rows.map((invoice) => (
            <li key={invoice.id}>
              <Card>
                <CardContent className="grid gap-1 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold" dir="ltr">
                      {invoice.invoiceNo}
                    </span>
                    <span className="font-semibold">{display.money(invoice.amount)}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">
                    {display.day(invoice.effectiveDate)}
                  </p>
                  {invoice.orderId && invoice.orderNo ? (
                    <Link
                      to={`/orders/${invoice.orderId}`}
                      className="min-h-touch inline-flex items-center text-sm text-primary underline"
                    >
                      {t('portal.invoices.forOrder', { no: invoice.orderNo })}
                    </Link>
                  ) : null}
                </CardContent>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {query.hasNextPage ? (
        <Button
          variant="outline"
          size="touch"
          loading={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t('common.loadMore')}
        </Button>
      ) : null}
    </div>
  );
}
