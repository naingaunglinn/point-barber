'use client';

import { useLocale } from 'next-intl';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';

import { useEmployee } from '../../lib/employees/queries';
import { primaryAssignment } from '../../lib/roles/primary-role';

// The primary role label under the name in the user menu (add-role-permission-matrix spec "The employee list filters
// by role and the user menu names the primary role" · AD-NAV-07 · owner RM7 · design D9 · task 9.5): the name, in the
// current language, of the user's unrevoked assignment with the earliest `assigned_at` (ties by id), read from the
// user's own `GET /v1/employees/{own id}` (own record: P1.EMP.03 answers it to anyone). A user with no role, or
// while the record is not there yet, shows no label.

export function PrimaryRoleLabel({ employeeId }: Readonly<{ employeeId: string }>) {
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const employee = useEmployee(employeeId).data;
  const primary = employee === undefined ? null : primaryAssignment(employee.roles);
  if (primary === null) return null;
  return (
    <span className="text-xs text-muted-foreground" data-testid="user-menu-role">
      {localized(primary.role, 'name', locale)}
    </span>
  );
}
