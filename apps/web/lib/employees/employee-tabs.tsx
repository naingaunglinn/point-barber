'use client';

import { BranchesTab } from '../../components/employees/BranchesTab';
import '../eligibility/employee-services-tab';
import { holdsForEmployee } from './access';
import { registerEmployeeTab } from './registry';

// The tabs the employee page has from this change (add-employee-management spec "The employee page has the
// tabs the caller may use" · AD-EMP-02 · task 10.1): Profile 1, Branches 2 and Access 8. The page imports this
// module; a change that owns another tab (Roles 3 · Services 4 · Schedule 5 · Attendance 5.5 · Pay 6 · Documents 7 ·
// Activity 9) calls `registerEmployeeTab` from its own client module and adds one `import` line here.

/**
 * Profile — what a page reader sees first. Its content is the Profile tab of task 10.2 (the next pull
 * request); until then the panel is empty.
 */
function ProfilePending() {
  return <div data-testid="employee-profile-pending" />;
}

/** Access — visible to a holder of `employee.access_update` in scope. Its content is task 11.1. */
function AccessPending() {
  return <div data-testid="employee-access-pending" />;
}

registerEmployeeTab({
  key: 'profile',
  labelKey: 'employee.tab.profile',
  order: 1,
  visible: () => true,
  content: ProfilePending,
});

registerEmployeeTab({
  key: 'branches',
  labelKey: 'employee.tab.branches',
  order: 2,
  visible: () => true,
  content: BranchesTab,
});

registerEmployeeTab({
  key: 'access',
  labelKey: 'employee.tab.access',
  order: 8,
  visible: ({ can, employee }) =>
    holdsForEmployee(can, 'employee.access_update', employee.branch_ids),
  content: AccessPending,
});
