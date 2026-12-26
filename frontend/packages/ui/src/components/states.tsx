import { FileQuestion, Inbox, Lock, RefreshCw, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../lib/cn';
import { Button } from './button';
import { Skeleton } from './skeleton';

interface StateLayoutProps {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  className?: string;
  role?: 'status' | 'alert';
}

function StateLayout({ icon, title, description, action, className, role }: StateLayoutProps) {
  return (
    <div
      role={role}
      className={cn(
        'flex flex-col items-center justify-center gap-3 rounded-lg border border-dashed px-6 py-12 text-center',
        className,
      )}
    >
      <div className="text-muted-foreground [&_svg]:size-8" aria-hidden="true">
        {icon}
      </div>
      <h2 className="text-base font-semibold">{title}</h2>
      {description ? <p className="max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  className,
}: Omit<StateLayoutProps, 'icon' | 'role'>) {
  return (
    <StateLayout
      icon={<Inbox />}
      title={title}
      description={description}
      action={action}
      className={className}
    />
  );
}

export interface ErrorStateProps {
  title?: ReactNode;
  message?: ReactNode;
  /** Shown on staff screens to help support (UX 8.3). */
  requestId?: string | undefined;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({ title, message, requestId, onRetry, className }: ErrorStateProps) {
  const { t } = useTranslation();
  return (
    <StateLayout
      role="alert"
      icon={<WifiOff />}
      title={title ?? t('states.error.title')}
      description={
        <>
          {message ?? t('states.error.description')}
          {requestId ? (
            <span className="mt-2 block font-mono text-xs">
              {t('states.error.requestId', { id: requestId })}
            </span>
          ) : null}
        </>
      }
      action={
        onRetry ? (
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw aria-hidden="true" />
            {t('common.retry')}
          </Button>
        ) : null
      }
      className={className}
    />
  );
}

export function PermissionDenied({
  action,
  className,
}: {
  action?: ReactNode;
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <StateLayout
      role="alert"
      icon={<Lock />}
      title={t('states.forbidden.title')}
      description={t('states.forbidden.description')}
      action={action}
      className={className}
    />
  );
}

export function NotFoundState({ action, className }: { action?: ReactNode; className?: string }) {
  const { t } = useTranslation();
  return (
    <StateLayout
      icon={<FileQuestion />}
      title={t('states.notFound.title')}
      description={t('states.notFound.description')}
      action={action}
      className={className}
    />
  );
}

/** Skeleton shown while a page or list loads (never a spinner before 300 ms, UX 9.1). */
export function PageSkeleton({ rows = 5, label }: { rows?: number; label?: string }) {
  const { t } = useTranslation();
  return (
    <div role="status" aria-live="polite" className="grid gap-4">
      <span className="sr-only">{label ?? t('common.loading')}</span>
      <Skeleton className="h-8 w-48" />
      <div className="grid gap-2">
        {Array.from({ length: rows }, (_, index) => (
          <Skeleton key={index} className="h-12 w-full" />
        ))}
      </div>
    </div>
  );
}
