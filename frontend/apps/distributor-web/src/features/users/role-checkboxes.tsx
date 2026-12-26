import type { StaffRole } from '@distributor/api-client';
import { Checkbox, Label } from '@distributor/ui';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { STAFF_ROLES } from './constants';

/**
 * Multi-role picker. `ORDER_APPROVER` is an add-on that only makes sense with `SALES_REP`
 * (UX DW-SET-05, D53); it is disabled otherwise.
 */
export function RoleCheckboxes({
  value,
  onChange,
  disabled = false,
  invalid = false,
  describedBy,
}: {
  value: readonly StaffRole[];
  onChange: (roles: StaffRole[]) => void;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string | undefined;
}) {
  const { t } = useTranslation();
  const baseId = useId();
  const selected = new Set(value);

  const toggle = (role: StaffRole, checked: boolean) => {
    const next = new Set(selected);
    if (checked) next.add(role);
    else next.delete(role);
    if (!next.has('SALES_REP')) next.delete('ORDER_APPROVER');
    onChange(STAFF_ROLES.filter((r) => next.has(r)));
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2" aria-describedby={describedBy}>
      {STAFF_ROLES.map((role) => {
        const id = `${baseId}-${role}`;
        const addOnDisabled = role === 'ORDER_APPROVER' && !selected.has('SALES_REP');
        return (
          <div key={role} className="flex min-h-10 items-center gap-3">
            <Checkbox
              id={id}
              checked={selected.has(role)}
              disabled={disabled || addOnDisabled}
              aria-invalid={invalid || undefined}
              onCheckedChange={(checked) => toggle(role, checked === true)}
            />
            <Label htmlFor={id}>{t(`roles.${role}`)}</Label>
          </div>
        );
      })}
    </div>
  );
}
