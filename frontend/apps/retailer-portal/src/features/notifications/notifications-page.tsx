import { useListPortalNotificationsInfinite, type Notification } from '@distributor/api-client';
import { Button, Card, CardContent, EmptyState, PageSkeleton } from '@distributor/ui';
import { Bell, BellDot } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { OfflineState, QueryError } from '../../components/query-gate';
import { useDisplay } from '../../lib/display';
import { flattenPages, pageOptions } from '../../lib/pagination';

/** The retailer's own notifications, already in their language. */
export function NotificationsPage() {
  const { t } = useTranslation();
  const query = useListPortalNotificationsInfinite({ limit: 20 }, { query: pageOptions });
  const rows = flattenPages(query.data);
  return (
    <div className="grid gap-4">
      <h1 className="text-2xl font-semibold">{t('portal.notifications.title')}</h1>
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
          title={t('portal.notifications.empty')}
          description={t('portal.notifications.emptyBody')}
        />
      ) : (
        <ul className="grid gap-3">
          {rows.map((notification) => (
            <li key={notification.id}>
              <NotificationCard notification={notification} />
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

function NotificationCard({ notification }: { notification: Notification }) {
  const { t } = useTranslation();
  const display = useDisplay();
  const unread = notification.readAt === null;
  const Icon = unread ? BellDot : Bell;
  return (
    <Card className={unread ? 'border-primary/40' : ''}>
      <CardContent className="flex items-start gap-3 p-4">
        <Icon className="mt-0.5 size-5 shrink-0 text-primary" aria-hidden="true" />
        <div className="grid gap-0.5">
          <p className="font-semibold">
            {notification.title}
            {unread ? <span className="sr-only"> ({t('portal.notifications.unread')})</span> : null}
          </p>
          <p className="text-sm">{notification.body}</p>
          <p className="text-xs text-muted-foreground">
            {display.dateTime(notification.createdAt)}
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
