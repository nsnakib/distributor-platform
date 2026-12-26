import { useGetOrderHistory, type OrderHistoryItem } from '@distributor/api-client';
import { ErrorState, PageSkeleton, useErrorMessage } from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { HoldReasonBadges } from './hold-reasons';
import { OrderStatusBadge } from './order-status-badge';

function TimelineItem({ item }: { item: OrderHistoryItem }) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const actor =
    item.actorType === 'SYSTEM' ? t('orders.timeline.system') : (item.actorLabel ?? '—');
  return (
    <li className="grid gap-1 border-s-2 ps-4 pb-4 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        {item.from ? (
          <>
            <span className="text-xs text-muted-foreground">
              {t(`orders.status.${item.from}`, { defaultValue: item.from })}
            </span>
            <ArrowRight className="size-3.5 rtl:rotate-180" aria-hidden="true" />
          </>
        ) : null}
        <OrderStatusBadge status={item.to} />
      </div>
      <p className="text-sm text-muted-foreground">
        {actor} · <time dateTime={item.at}>{formatters.dateTime(item.at)}</time>
      </p>
      {item.reason ? <p className="text-sm">{item.reason}</p> : null}
      <HoldReasonBadges reasons={item.holdReasons} />
    </li>
  );
}

/** FE-3.01: `GET /orders/{id}/history`, oldest first. */
export function OrderTimeline({ orderId }: { orderId: string }) {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const history = useGetOrderHistory(orderId, {
    query: {
      select: (response) =>
        [...response.data.items].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    },
  });
  if (history.isPending) return <PageSkeleton rows={2} />;
  if (history.isError) {
    return (
      <ErrorState
        message={describe(history.error)}
        requestId={history.error.requestId}
        onRetry={() => void history.refetch()}
      />
    );
  }
  if (history.data.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('orders.timeline.empty')}</p>;
  }
  return (
    <ol className="grid" aria-label={t('orders.timeline.title')}>
      {history.data.map((item, index) => (
        <TimelineItem key={`${item.at}-${index}`} item={item} />
      ))}
    </ol>
  );
}
