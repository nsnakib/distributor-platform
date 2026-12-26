import type { ImportStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { CircleCheck, CircleX, Clock, Loader, Ban } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  QUEUED: { variant: 'secondary', icon: Clock },
  VALIDATING: { variant: 'secondary', icon: Loader },
  FAILED: { variant: 'destructive', icon: CircleX },
  COMPLETED: { variant: 'success', icon: CircleCheck },
  CANCELLED: { variant: 'outline', icon: Ban },
} as const;

/** Icon plus text plus colour (UX 1.7). */
export function ImportStatusBadge({ status }: { status: ImportStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`imports.status.${status}`)}
    </Badge>
  );
}
