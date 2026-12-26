import { Badge } from '@distributor/ui';
import { Archive, CircleCheck, CircleSlash, PauseCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Colour plus icon plus text, never colour alone (UX 1.7). `data-state` carries the exact key. */
const STYLE = {
  ACTIVE: { variant: 'success', icon: CircleCheck },
  INACTIVE: { variant: 'secondary', icon: PauseCircle },
  BLOCKED: { variant: 'warning', icon: CircleSlash },
  ARCHIVED: { variant: 'secondary', icon: Archive },
} as const;

export type EntityStatus = keyof typeof STYLE;

export function StatusBadge({ status }: { status: EntityStatus }) {
  const { t } = useTranslation();
  const style = STYLE[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`status.${status}`)}
    </Badge>
  );
}
