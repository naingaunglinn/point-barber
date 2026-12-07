'use client';

import { EmployeeServicesTab } from '../../components/eligibility/EmployeeServicesTab';
import { registerEmployeeTab } from '../employees/registry';
import { holdsEligibilityForEmployee } from './employee-services';

// The Services tab of the employee page (add-service-eligibility spec "The employee detail page has a Services
// tab" · AD-EMP-02 order 4): registered once from this module, which `lib/employees/employee-tabs.tsx` imports.
// Hidden unless the caller holds an `eligibility.*` code covering one of the employee's active branches.

registerEmployeeTab({
  key: 'services',
  labelKey: 'employee.tab.services',
  order: 4,
  visible: ({ can, employee }) => holdsEligibilityForEmployee(can, employee.branch_ids),
  content: EmployeeServicesTab,
});
