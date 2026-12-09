'use client';

import { AccessTab } from '../../components/employees/AccessTab';
import { BranchesTab } from '../../components/employees/BranchesTab';
import { DocumentsTab } from '../../components/employees/DocumentsTab';
import { ProfileTab } from '../../components/employees/ProfileTab';
import { RolesTab } from '../../components/roles/RolesTab';
import { EmployeeScheduleTab } from '../../components/schedule/EmployeeScheduleTab';
import '../eligibility/employee-services-tab';
import { ROLE_CODES } from '../roles/access';
import { holdsScheduleAt } from '../schedule/access';
import { EMPLOYEE_CODES, holdsForEmployee } from './access';
import { registerEmployeeTab } from './registry';

// The tabs the employee page has from this change (add-employee-management spec "The employee page has the
// tabs the caller may use" · AD-EMP-02 · task 10.1): Profile 1, Branches 2 and Access 8, Roles 3 of
// add-role-permission-matrix, and Documents 7 of
// add-employee-documents. The page imports this
// module; a change that owns another tab (Roles 3 · Services 4 · Schedule 5 · Attendance 5.5 · Pay 6 ·
// Activity 9) calls `registerEmployeeTab` from its own client module and adds one `import` line here.

registerEmployeeTab({
  key: 'profile',
  labelKey: 'employee.tab.profile',
  order: 1,
  visible: () => true,
  content: ProfileTab,
});

registerEmployeeTab({
  key: 'branches',
  labelKey: 'employee.tab.branches',
  order: 2,
  visible: () => true,
  content: BranchesTab,
});

/**
 * Roles — one row per role assignment (add-role-permission-matrix spec "The employee page has a Roles tab with one row
 * per assignment" · AD-EMP-02 · design D9): shown to a holder of any `role.*` code, or of any `employee.*` code with
 * reach over the employee. `holdsForEmployee` counts a branch-scope grant of a private code for nothing (ADR-012
 * A1-1), so a branch-scope holder of only `employee.documents` has no tab (and no page).
 */
registerEmployeeTab({
  key: 'roles',
  labelKey: 'employee.tab.roles',
  order: 3,
  visible: ({ can, employee }) =>
    ROLE_CODES.some((code) => can(code)) ||
    EMPLOYEE_CODES.some((code) => holdsForEmployee(can, code, employee.branch_ids)),
  content: RolesTab,
});

/**
 * Schedule — the weekly pattern editor of add-schedule-patterns (spec "The weekly pattern editor" · AD-EMP-02 ·
 * task 7.2): shown with a `schedule.*` code over one of the employee's active branches. The page itself stays a
 * 403 for a Barber, who sees his own shifts under *My schedule*.
 */
registerEmployeeTab({
  key: 'schedule',
  labelKey: 'employee.tab.schedule',
  order: 5,
  visible: ({ can, employee }) =>
    employee.branch_ids.some((branchId) => holdsScheduleAt(can, branchId)),
  content: EmployeeScheduleTab,
});

/**
 * Documents — the files of an employee (add-employee-documents spec "The employee page gets a Documents tab" ·
 * AD-EMP-02 · D-EMP-03 · owner F11): only a company-scope holder of `employee.documents`, whatever the employee's
 * status, and not any other user — a branch-scope grant of a private code reaches nothing.
 */
registerEmployeeTab({
  key: 'documents',
  labelKey: 'employee.tab.documents',
  order: 7,
  visible: ({ can }) => can('employee.documents', { level: 'company' }),
  content: DocumentsTab,
});

registerEmployeeTab({
  key: 'access',
  labelKey: 'employee.tab.access',
  order: 8,
  visible: ({ can, employee }) =>
    holdsForEmployee(can, 'employee.access_update', employee.branch_ids),
  content: AccessTab,
});
