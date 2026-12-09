'use client';

import { useLocale, useTranslations } from 'next-intl';

import { isLocale } from '@point/i18n';
import { localized } from '@point/shared';
import { ChoiceGroup } from '@point/ui';

import { useRoles } from '../../lib/roles/queries';
import { useCan } from '../../lib/session/grants';

// The role select of the employee list (add-role-permission-matrix spec "The employee list filters by role and the
// user menu names the primary role" · D-EMP-06 · design D9 · tasks 9.3 / 9.4): the non-archived roles of P1.RL.01,
// kept in the address as `role_id` by the list screen and sent as `role_id` of P1.EMP.01. Shown to a caller who holds
// `role.view⁺` or `employee.view`; with neither (or while the roles cannot be read) nothing is shown.

const ALL = 'all';

export function RoleFilter({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (roleId: string) => void }>) {
  const t = useTranslations('roles');
  const raw = useLocale();
  const locale = isLocale(raw) ? raw : 'my';
  const can = useCan();
  const allowed = can('role.view') || can('employee.view');
  const roles = useRoles(false);
  if (!allowed || roles.data === undefined) return null;
  return (
    <ChoiceGroup
      aria-label={t('filter.label')}
      value={value === '' ? ALL : value}
      onChange={(next) => onChange(next === ALL ? '' : next)}
      options={[
        { value: ALL, label: t('filter.all'), testId: 'employee-role-all' },
        ...roles.data.map((role) => ({
          value: role.id,
          label: localized(role, 'name', locale),
          testId: `employee-role-${role.id}`,
        })),
      ]}
      data-testid="employee-role-filter"
    />
  );
}
