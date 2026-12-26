import {
  invalidateApiPath,
  useGetUnreadNotificationCount,
  useListNotificationsInfinite,
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  type Notification,
} from '@distributor/api-client';
import {
  Badge,
  Button,
  ErrorState,
  Popover,
  PopoverContent,
  PopoverTrigger,
  PageSkeleton,
  useErrorMessage,
  useProblemHandler,
} from '@distributor/ui';
import { useFormatters } from '@distributor/ui/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { flattenPages, pageOptions } from '../../lib/pagination';

/** The unread count is polled once a minute (the API caches nothing here, but people do not need more). */
export const NOTIFICATION_POLL_MS = 60_000;

function NotificationItem({
  notification,
  onRead,
  busy,
}: {
  notification: Notification;
  onRead: (id: string) => void;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const formatters = useFormatters();
  const unread = notification.readAt === null;
  return (
    <li className="grid gap-1 border-b px-4 py-3 last:border-b-0" data-unread={unread}>
      <div className="flex items-start justify-between gap-2">
        <p className={unread ? 'text-sm font-semibold' : 'text-sm'}>
          {unread ? <span className="sr-only">{t('notifications.unread')}: </span> : null}
          {notification.title}
        </p>
        {unread ? <Badge variant="default">{t('notifications.new')}</Badge> : null}
      </div>
      <p className="text-sm text-muted-foreground">{notification.body}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {formatters.dateTime(notification.createdAt)}
        </span>
        {unread ? (
          <Button
            variant="ghost"
            size="sm"
            disabled={busy}
            aria-label={t('notifications.markReadFor', { title: notification.title })}
            onClick={() => onRead(notification.id)}
          >
            {t('notifications.markRead')}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

/** FE-7.03: the bell in the app header: unread count, the list, mark read and mark all read. */
export function NotificationBell() {
  const { t } = useTranslation();
  const describe = useErrorMessage();
  const handleProblem = useProblemHandler();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const unread = useGetUnreadNotificationCount({
    query: {
      select: (response) => response.data.count,
      refetchInterval: NOTIFICATION_POLL_MS,
      staleTime: NOTIFICATION_POLL_MS / 2,
    },
  });
  const list = useListNotificationsInfinite(
    { limit: 20 },
    { query: { ...pageOptions, enabled: open, staleTime: 0 } },
  );
  const markRead = useMarkNotificationRead();
  const markAll = useMarkAllNotificationsRead();
  const items = flattenPages(list.data);
  const count = unread.data ?? 0;

  // Polling raises the count while the person is elsewhere on the page: say so in a polite live
  // region (the bell's own label changes silently). The first load announces nothing.
  const [announcement, setAnnouncement] = useState('');
  const previous = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (unread.data === undefined) return;
    const before = previous.current;
    previous.current = unread.data;
    if (before !== undefined && unread.data > before) {
      setAnnouncement(t('notifications.newArrived', { count: unread.data - before }));
    }
  }, [unread.data, t]);

  const refresh = () => invalidateApiPath(queryClient, '/api/v1/notifications');
  const run = (action: Promise<unknown>) =>
    void action.then(refresh).catch((error: unknown) => handleProblem(error));

  return (
    <>
      <span role="status" aria-live="polite" className="sr-only">
        {announcement}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="relative"
            aria-label={
              count > 0 ? t('notifications.bellUnread', { count }) : t('notifications.bell')
            }
          >
            <Bell aria-hidden="true" />
            {count > 0 ? (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -end-0.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-5 text-destructive-foreground"
              >
                {count > 99 ? '99+' : count}
              </span>
            ) : null}
          </Button>
        </PopoverTrigger>
        <PopoverContent aria-label={t('notifications.title')}>
          <div className="flex items-center justify-between gap-2 border-b px-4 py-3">
            <h2 className="text-sm font-semibold">{t('notifications.title')}</h2>
            <Button
              variant="ghost"
              size="sm"
              disabled={count === 0 || markAll.isPending}
              onClick={() => run(markAll.mutateAsync())}
            >
              <CheckCheck aria-hidden="true" />
              {t('notifications.markAllRead')}
            </Button>
          </div>
          <div className="max-h-96 overflow-y-auto">
            {list.isPending ? (
              <div className="p-4">
                <PageSkeleton rows={2} />
              </div>
            ) : null}
            {list.isError ? (
              <ErrorState
                className="m-3 border-0"
                message={describe(list.error)}
                onRetry={() => void list.refetch()}
              />
            ) : null}
            {list.isSuccess && items.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {t('notifications.empty')}
              </p>
            ) : null}
            {items.length > 0 ? (
              <ul aria-label={t('notifications.title')}>
                {items.map((notification) => (
                  <NotificationItem
                    key={notification.id}
                    notification={notification}
                    busy={markRead.isPending}
                    onRead={(id) => run(markRead.mutateAsync({ id }))}
                  />
                ))}
              </ul>
            ) : null}
            {list.hasNextPage ? (
              <div className="flex justify-center border-t p-2">
                <Button
                  variant="ghost"
                  size="sm"
                  loading={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  {t('common.loadMore')}
                </Button>
              </div>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
    </>
  );
}
