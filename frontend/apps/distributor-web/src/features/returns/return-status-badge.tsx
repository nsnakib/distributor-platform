import type { ReturnStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { CircleCheck, CircleX, Hourglass, PackageCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  REQUESTED: { variant: 'warning', icon: Hourglass },
  APPROVED: { variant: 'default', icon: CircleCheck },
  REJECTED: { variant: 'destructive', icon: CircleX },
  RECEIVED: { variant: 'success', icon: PackageCheck },
} as const;

/** Colour plus icon plus text, never colour alone (UX 1.7). */
export function ReturnStatusBadge({ status }: { status: ReturnStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`returns.status.${status}`)}
    </Badge>
  );
}

export function ConditionBadge({ condition }: { condition: 'GOOD' | 'DAMAGED' }) {
  const { t } = useTranslation();
  return (
    <Badge variant={condition === 'GOOD' ? 'success' : 'destructive'} data-condition={condition}>
      {t(`returns.condition.${condition}`)}
    </Badge>
  );
}
