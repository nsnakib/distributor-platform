import type { TripStatus } from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import { Ban, CalendarClock, CircleCheck, PackageCheck, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  PLANNED: { variant: 'secondary', icon: CalendarClock },
  DISPATCHED: { variant: 'default', icon: Truck },
  RETURNED: { variant: 'warning', icon: PackageCheck },
  CLOSED: { variant: 'success', icon: CircleCheck },
  CANCELLED: { variant: 'outline', icon: Ban },
} as const;

/** Colour plus icon plus text, never colour alone (UX 1.7). */
export function TripStatusBadge({ status }: { status: TripStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`trips.status.${status}`)}
    </Badge>
  );
}
