import { useListPortalReturnsInfinite, type PortalReturn } from '@distributor/api-client';
import { Badge, Button, Card, CardContent, EmptyState, PageSkeleton } from '@distributor/ui';
import { CheckCircle2, Clock, PackageCheck, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { flattenPages, pageOptions } from '../../lib/pagination';

const STATUS = {
  REQUESTED: { icon: Clock, tone: 'warning' },
  APPROVED: { icon: CheckCircle2, tone: 'default' },
  REJECTED: { icon: XCircle, tone: 'destructive' },
  RECEIVED: { icon: PackageCheck, tone: 'success' },
} as const;

/** RP-RET-02: the retailer's return requests and where each one stands. */
export function ReturnsPage() {
  const { t } = useTranslation();
  const query = useListPortalReturnsInfinite({ limit: 20 }, { query: pageOptions });
  const rows = flattenPages(query.data);
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.returns.title')}</h1>
      <Button asChild size="touch">
        <Link to="/returns/new">{t('portal.returns.request')}</Link>
      </Button>
      {query.isPending ? (
        query.fetchStatus === 'paused' ? (
          <OfflineState onRetry={() => void query.refetch()} />
        ) : (
          <PageSkeleton rows={3} />
        )
      ) : query.isError ? (
        <QueryError error={query.error} onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState title={t('portal.returns.empty')} description={t('portal.returns.emptyBody')} />
      ) : (
        <ul className="grid gap-3">
          {rows.map((row) => (
            <li key={row.id}>
              <ReturnRow row={row} />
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

function ReturnRow({ row }: { row: PortalReturn }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const { icon: Icon, tone } = STATUS[row.status];
  return (
    <Card>
      <CardContent className="grid gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="font-semibold" dir="ltr">
            {row.returnNo}
          </span>
          <Badge variant={tone} className="px-2.5 py-1 text-sm">
            <Icon className="size-4" aria-hidden="true" />
            {t(`portal.returns.status.${row.status}`)}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {t('portal.returns.forOrder', { no: row.orderNo })} · {display.date(row.requestedAt)}
        </p>
        <ul className="text-sm">
          {row.lines.map((line) => (
            <li key={line.id}>
              {line.productName} × {display.number(line.quantityBase)}
            </li>
          ))}
        </ul>
        {row.status === 'REJECTED' && row.rejectionReason ? (
          <p className="text-sm">
            {t('portal.returns.rejectedBecause', { reason: row.rejectionReason })}
          </p>
        ) : null}
        {row.status === 'APPROVED' ? (
          <p className="text-sm text-muted-foreground">{t('portal.returns.pickupNote')}</p>
        ) : null}
        {row.status === 'RECEIVED' && row.creditNote ? (
          <p className="text-sm font-medium">
            {t('portal.returns.credit', { amount: display.money(row.creditNote.amount) })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
