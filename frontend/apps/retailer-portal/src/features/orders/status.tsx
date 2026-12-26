import type { PortalOrderSummary } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import {
  Ban,
  CheckCircle2,
  CircleAlert,
  Clock,
  PackageCheck,
  ShieldQuestion,
  Truck,
  XCircle,
  type LucideIcon,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

type Tone = 'default' | 'secondary' | 'success' | 'warning' | 'destructive' | 'outline';

const STATUS: Record<string, { icon: LucideIcon; tone: Tone }> = {
  SUBMITTED: { icon: Clock, tone: 'default' },
  UNDER_REVIEW: { icon: ShieldQuestion, tone: 'warning' },
  ACCEPTED: { icon: CheckCircle2, tone: 'default' },
  REJECTED: { icon: XCircle, tone: 'destructive' },
  PICKING: { icon: PackageCheck, tone: 'default' },
  PACKED: { icon: PackageCheck, tone: 'default' },
  DISPATCHED: { icon: Truck, tone: 'default' },
  DELIVERED: { icon: CheckCircle2, tone: 'success' },
  PARTIALLY_DELIVERED: { icon: CircleAlert, tone: 'warning' },
  DELIVERY_FAILED: { icon: CircleAlert, tone: 'destructive' },
  CANCELLED: { icon: Ban, tone: 'secondary' },
};

/** The status in the retailer's words: ON_HOLD arrives as UNDER_REVIEW (D50), no reasons. */
export function OrderStatusChip({ order }: { order: Pick<PortalOrderSummary, 'displayStatus'> }) {
  return <StatusChip status={order.displayStatus} />;
}

export function StatusChip({ status }: { status: string }) {
  const { t } = useTranslation();
  const known = STATUS[status];
  const Icon = known?.icon ?? Clock;
  return (
    <Badge variant={known?.tone ?? 'outline'} className="px-2.5 py-1 text-sm">
      <Icon className="size-4" aria-hidden="true" />
      {known ? t(`portal.status.${status}`) : status}
    </Badge>
  );
}
