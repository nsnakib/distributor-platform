import type { OrderStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import {
  Ban,
  CircleCheck,
  CircleX,
  FilePen,
  PackageCheck,
  PackageOpen,
  PauseCircle,
  Send,
  Truck,
  TriangleAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  DRAFT: { variant: 'secondary', icon: FilePen },
  SUBMITTED: { variant: 'secondary', icon: Send },
  ON_HOLD: { variant: 'warning', icon: PauseCircle },
  ACCEPTED: { variant: 'success', icon: CircleCheck },
  PICKING: { variant: 'default', icon: PackageOpen },
  PACKED: { variant: 'default', icon: PackageCheck },
  DISPATCHED: { variant: 'default', icon: Truck },
  DELIVERED: { variant: 'success', icon: CircleCheck },
  PARTIALLY_DELIVERED: { variant: 'warning', icon: TriangleAlert },
  DELIVERY_FAILED: { variant: 'destructive', icon: CircleX },
  REJECTED: { variant: 'destructive', icon: CircleX },
  CANCELLED: { variant: 'outline', icon: Ban },
} as const;

/** Colour plus icon plus text, never colour alone (UX 1.7). `data-state` carries the exact key. */
export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`orders.status.${status}`)}
    </Badge>
  );
}
