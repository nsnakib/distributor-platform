import type {
  InvitationStatus as InvitationStatusType,
  Role,
  UserStatus as UserStatusType,
} from '@distributor/api-client';
import { Badge } from '@distributor/ui';
import {
  CircleCheck,
  CircleDashed,
  CircleSlash,
  Clock,
  Lock,
  MailCheck,
  Undo2,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Status badges use colour + icon + text, never colour alone (UX 1.7). */
const userStatusStyle = {
  INVITED: { variant: 'secondary', icon: Clock },
  ACTIVE: { variant: 'success', icon: CircleCheck },
  LOCKED: { variant: 'warning', icon: Lock },
  DISABLED: { variant: 'destructive', icon: CircleSlash },
} as const;

const invitationStatusStyle = {
  PENDING: { variant: 'secondary', icon: Clock },
  ACCEPTED: { variant: 'success', icon: MailCheck },
  EXPIRED: { variant: 'warning', icon: CircleDashed },
  REVOKED: { variant: 'destructive', icon: Undo2 },
} as const;

export function UserStatusBadge({ status }: { status: UserStatusType }) {
  const { t } = useTranslation();
  const style = userStatusStyle[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`userStatus.${status}`)}
    </Badge>
  );
}

export function InvitationStatusBadge({ status }: { status: InvitationStatusType }) {
  const { t } = useTranslation();
  const style = invitationStatusStyle[status];
  return (
    <Badge variant={style.variant} data-state={status}>
      <style.icon aria-hidden="true" />
      {t(`invitationStatus.${status}`)}
    </Badge>
  );
}

export function RoleBadges({ roles }: { roles: readonly Role[] }) {
  const { t } = useTranslation();
  return (
    <span className="flex flex-wrap gap-1">
      {roles.map((role) => (
        <Badge key={role} variant={role === 'ORDER_APPROVER' ? 'outline' : 'default'}>
          {t(`roles.${role}`)}
        </Badge>
      ))}
    </span>
  );
}
