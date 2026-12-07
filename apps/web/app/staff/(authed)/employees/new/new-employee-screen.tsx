'use client';

import { useTranslations } from 'next-intl';

import { PageHeader, useGuardedRouter } from '@point/ui';

import { EmployeeForm } from '../../../../../components/employees/EmployeeForm';
import { useEmployeeAccess } from '../../../../../lib/employees/access';
import { useCreateEmployee } from '../../../../../lib/employees/writes';
import { RefusedPage } from '../../../../../lib/session/main-query-state';

// /employees/new — New employee (add-employee-management spec "The new-employee form creates the person and sends
// the invite" · AD-FORM-01 · AD-PERM-02 · task 9.5): only with `employee.create`, else the forbidden page. Save →
// P1.EMP.02 → the toast "Employee added" and the new employee's page. Cancel goes back to the list.
export function NewEmployeeScreen() {
  const t = useTranslations('employee.list');
  const router = useGuardedRouter();
  const access = useEmployeeAccess();
  const create = useCreateEmployee();
  if (!access.create) return <RefusedPage code="forbidden" />;
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6" data-testid="employee-new-screen">
      <title>{t('new')}</title>
      <PageHeader title={t('new')} />
      <EmployeeForm
        save={(body) => create.mutateAsync(body)}
        onSaved={(employee) => router.bypass(() => router.push(`/employees/${employee.id}`))}
        onCancel={() => router.push('/employees')}
      />
    </div>
  );
}
