import type { PaymentStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { CircleCheck, CircleX, Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  PENDING_VERIFICATION: { variant: 'warning', icon: Hourglass },
  VERIFIED: { variant: 'success', icon: CircleCheck },
  REJECTED: { variant: 'destructive', icon: CircleX },
} as const;

/** Colour plus icon plus text, never colour alone. */
export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`payments.status.${status}`)}
    </Badge>
  );
}
