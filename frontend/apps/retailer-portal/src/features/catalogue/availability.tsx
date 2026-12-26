import type { PortalAvailability } from '@distributor/api-client';
import { CheckCircle2, CircleOff, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

const STYLE = {
  IN_STOCK: { icon: CheckCircle2, className: 'text-success' },
  LOW: { icon: TriangleAlert, className: 'text-warning-foreground' },
  OUT: { icon: CircleOff, className: 'text-destructive' },
} as const;

/** A hint, never a quantity: icon and words together (colour is not the only signal). */
export function Availability({ value }: { value: PortalAvailability }) {
  const { t } = useTranslation();
  const { icon: Icon, className } = STYLE[value];
  return (
    <span className={`inline-flex items-center gap-1 text-sm font-medium ${className}`}>
      <Icon className="size-4" aria-hidden="true" />
      {t(`portal.availability.${value}`)}
    </span>
  );
}
