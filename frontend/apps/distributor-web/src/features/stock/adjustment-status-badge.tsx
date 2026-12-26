import type { AdjustmentStatus, StockCountStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { CircleCheck, CircleX, Clock, Lock, Send } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Colour, icon and text together, never colour alone (UX 1.7). */
const ADJUSTMENT = {
  PENDING: { variant: 'warning', icon: Clock },
  APPROVED: { variant: 'success', icon: CircleCheck },
  REJECTED: { variant: 'destructive', icon: CircleX },
} as const;

export function AdjustmentStatusBadge({ status }: { status: AdjustmentStatus }) {
  const { t } = useTranslation();
  const style = ADJUSTMENT[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`stock.adjustmentStatus.${status}`)}
    </Badge>
  );
}

const COUNT = {
  DRAFT: { variant: 'secondary', icon: Clock },
  SUBMITTED: { variant: 'warning', icon: Send },
  CLOSED: { variant: 'success', icon: Lock },
} as const;

export function CountStatusBadge({ status }: { status: StockCountStatus }) {
  const { t } = useTranslation();
  const style = COUNT[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`stock.countStatus.${status}`)}
    </Badge>
  );
}
