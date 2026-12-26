import { useListPortalPaymentsInfinite, type PortalPayment } from '@distributor/api-client';
import { Badge, Button, Card, CardContent, EmptyState, PageSkeleton } from '@distributor/ui';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { flattenPages, pageOptions } from '../../lib/pagination';

const STATUS = {
  PENDING_VERIFICATION: { icon: Clock, tone: 'warning' },
  VERIFIED: { icon: CheckCircle2, tone: 'success' },
  REJECTED: { icon: XCircle, tone: 'destructive' },
} as const;

/** RP-ACC-03: the payment references the retailer sent and what happened to them. */
export function PaymentsPage() {
  const { t } = useTranslation();
  const query = useListPortalPaymentsInfinite({ limit: 20 }, { query: pageOptions });
  const rows = flattenPages(query.data);
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.payments.title')}</h1>
      <Button asChild size="touch">
        <Link to="/payments/new">{t('portal.payments.iPaid')}</Link>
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
        <EmptyState
          title={t('portal.payments.empty')}
          description={t('portal.payments.emptyBody')}
        />
      ) : (
        <ul className="grid gap-3">
          {rows.map((payment) => (
            <li key={payment.id}>
              <PaymentRow payment={payment} />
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

function PaymentRow({ payment }: { payment: PortalPayment }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const { icon: Icon, tone } = STATUS[payment.status];
  return (
    <Card>
      <CardContent className="grid gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <span className="text-lg font-semibold">{display.money(payment.amount)}</span>
          <Badge variant={tone} className="px-2.5 py-1 text-sm">
            <Icon className="size-4" aria-hidden="true" />
            {t(`portal.payments.status.${payment.status}`)}
          </Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          {t(`portal.payments.method.${payment.method}`)} · {display.day(payment.paidOn)}
          {payment.reference ? (
            <>
              {' · '}
              <span dir="ltr">{payment.reference}</span>
            </>
          ) : null}
        </p>
        {payment.status === 'PENDING_VERIFICATION' ? (
          <p className="text-sm">{t('portal.payments.pendingNote')}</p>
        ) : null}
        {payment.status === 'REJECTED' && payment.rejectionReason ? (
          <p className="text-sm">
            {t('portal.payments.rejectedBecause', { reason: payment.rejectionReason })}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
