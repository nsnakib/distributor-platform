import type { PickTaskStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { Ban, CircleCheck, Hourglass, PackageOpen } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  PENDING: { variant: 'secondary', icon: Hourglass },
  IN_PROGRESS: { variant: 'default', icon: PackageOpen },
  COMPLETED: { variant: 'success', icon: CircleCheck },
  CANCELLED: { variant: 'outline', icon: Ban },
} as const;

/** Colour plus icon plus text, never colour alone (UX 1.7). */
export function PickStatusBadge({ status }: { status: PickTaskStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`picking.status.${status}`)}
    </Badge>
  );
}
