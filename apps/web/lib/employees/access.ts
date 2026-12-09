'use client';

import { useCan } from '../session/grants';

// add-employee-management — who reaches what on Team › Employees (AD-NAV-02 · AD-PERM-02 · AD-PERM-03 ·
// API-PERM-07 · design D2 / D12): the eight `employee.*` codes. "Any code of the module" opens the menu and the
// screens (ADR-011 #4). `employee.documents` (add-employee-documents) is the module's one private code: `can()`
// counts it at company scope only (a branch-scope grant of a private code reaches nothing — ADR-012 A1-1), so
// a company-scope holder of that code alone opens Team › Employees and a branch-scope holder does not. The
// screens never show a control the API refuses; the API checks every request.

/** The nine codes of module `employee` (permissions.json): any of them opens the list and a page. */
export const EMPLOYEE_CODES = [
  'employee.view',
  'employee.create',
  'employee.update',
  'employee.delete',
  'employee.rating_update',
  'employee.earnings_update',
  'employee.access_update',
  'employee.branch_assign',
  'employee.documents',
] as const;

/** The grants' `can` of the signed-in area. */
export type EmployeeCan = ReturnType<typeof useCan>;

export interface EmployeeAccess {
  /** Any `employee.*` code at any scope: the menu item, the list and an employee's page. */
  readonly any: boolean;
  /** `employee.create` at any scope: *New employee*. */
  readonly create: boolean;
}

/** Any `employee.*` code — the rail is built above the branch context, so this needs the grants only. */
export function useHasEmployeeCode(): boolean {
  const can = useCan();
  return EMPLOYEE_CODES.some((code) => can(code));
}

export function useEmployeeAccess(): EmployeeAccess {
  const can = useCan();
  return {
    any: EMPLOYEE_CODES.some((code) => can(code)),
    create: can('employee.create'),
  };
}

/**
 * A branch no employee is assigned to: only a company-scope grant reaches it. An employee with no active
 * assignment is reachable by company scope alone (P1-RULE-11 · P1.EMP.07 "reading 1"), so asking about this
 * branch is how a screen asks "company scope?" with the `can` of the grants.
 */
export const NO_BRANCH_ID = '00000000-0000-0000-0000-000000000000';

/**
 * The caller holds `code` for the employee (P1-RULE-11): company scope, or a branch scope that covers one of
 * the employee's active branches. With no active branch only company scope passes.
 */
export function holdsForEmployee(
  can: EmployeeCan,
  code: (typeof EMPLOYEE_CODES)[number],
  activeBranchIds: readonly string[],
): boolean {
  if (activeBranchIds.length === 0) return can(code, { branchId: NO_BRANCH_ID });
  return activeBranchIds.some((branchId) => can(code, { branchId }));
}
