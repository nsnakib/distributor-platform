import type { ReceivableAdjustmentStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { CircleCheck, CircleX, Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  PENDING: { variant: 'warning', icon: Hourglass },
  APPROVED: { variant: 'success', icon: CircleCheck },
  REJECTED: { variant: 'destructive', icon: CircleX },
} as const;

export function ReceivableAdjustmentStatusBadge({
  status,
}: {
  status: ReceivableAdjustmentStatus;
}) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`receivableAdjustments.status.${status}`)}
    </Badge>
  );
}
