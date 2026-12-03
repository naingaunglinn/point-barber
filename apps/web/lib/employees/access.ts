'use client';

import { useCan } from '../session/grants';

// add-employee-management — who reaches what on Team › Employees (AD-NAV-02 · AD-PERM-02 · AD-PERM-03 ·
// API-PERM-07 · design D2 / D12): the eight `employee.*` codes. "Any code of the module" opens the menu and the
// screens (ADR-011 #4). The module has no private code yet; `employee.documents` (add-employee-documents)
// will be the one, and that change writes the rule "a branch-scope grant of a private code does not count"
// into `anyOf` (its tasks 1.4 / 1.5). The screens never show a control the API refuses; the API checks every
// request.

/** The eight codes of module `employee` (permissions.json): any of them opens the list and a page. */
export const EMPLOYEE_CODES = [
  'employee.view',
  'employee.create',
  'employee.update',
  'employee.delete',
  'employee.rating_update',
  'employee.earnings_update',
  'employee.access_update',
  'employee.branch_assign',
] as const;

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
