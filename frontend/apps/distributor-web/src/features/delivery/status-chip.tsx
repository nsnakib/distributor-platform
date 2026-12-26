import type { DeliveryStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { Check, CircleDashed, CloudUpload, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const VARIANT = {
  PENDING: 'secondary',
  DELIVERED: 'success',
  PARTIALLY_DELIVERED: 'warning',
  FAILED: 'destructive',
} as const;

const ICON = {
  PENDING: CircleDashed,
  DELIVERED: Check,
  PARTIALLY_DELIVERED: TriangleAlert,
  FAILED: X,
} as const;

/** Status of a stop, with an icon so it never relies on colour alone. */
export function StopStatusChip({ status }: { status: DeliveryStatus }) {
  const { t } = useTranslation();
  const Icon = ICON[status];
  return (
    <Badge variant={VARIANT[status]} className="px-2.5 py-1 text-sm">
      <Icon aria-hidden="true" className="size-4" />
      {t(`delivery.status.${status}`)}
    </Badge>
  );
}

/** Shown on a stop, a return or a payment until the server confirmed it. */
export function WaitingChip() {
  const { t } = useTranslation();
  return (
    <Badge variant="outline" className="px-2.5 py-1 text-sm">
      <CloudUpload aria-hidden="true" className="size-4" />
      {t('delivery.waitingToSync')}
    </Badge>
  );
}
