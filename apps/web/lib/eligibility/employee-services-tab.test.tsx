// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { FIXTURE_IDS } from '@point/shared/testing';

import '../employees/employee-tabs';
import { useEmployeeTabs } from '../employees/registry';

// add-service-eligibility task 5.2 — "The employee detail page has a Services tab": the tab sits at order 4,
// after Branches and before Access, and shows only to a holder of an `eligibility.*` code covering one of
// the employee's branches (Ma Hnin with and without the codes — AD-EMP-02 · AD-PERM-02).
const { branches, employees } = FIXTURE_IDS;
const EMPLOYEE = { id: employees.E004, user_id: 'u', branch_ids: [branches.B3] };
const holding =
  (...codes: string[]) =>
  (
    code: string,
    scope?: { readonly branchId?: string | undefined; readonly level?: 'company' | undefined },
  ) =>
    codes.includes(code) && scope?.branchId === branches.B3;
const keys = (can: ReturnType<typeof holding>) =>
  useEmployeeTabs({ can, employee: EMPLOYEE }).map((tab) => tab.key);

describe('the Services tab registration', () => {
  it('Scenario: Ma Hnin with eligibility.view — the tab is between Branches and Access', () => {
    expect(keys(holding('employee.view', 'eligibility.view'))).toStrictEqual([
      'profile',
      'branches',
      'services',
    ]);
  });

  it('eligibility.update alone is enough, and the tab carries its language key', () => {
    const [tab] = useEmployeeTabs({
      can: holding('eligibility.update'),
      employee: EMPLOYEE,
    }).filter((candidate) => candidate.key === 'services');
    expect([tab?.labelKey, tab?.order]).toStrictEqual(['employee.tab.services', 4]);
  });

  it('Scenario: No eligibility code — Ma Hnin holds employee.view only, the page has no Services tab', () => {
    expect(keys(holding('employee.view'))).not.toContain('services');
  });

  it('a code that covers another branch only does not show the tab', () => {
    const can = (
      code: string,
      scope?: { readonly branchId?: string | undefined; readonly level?: 'company' | undefined },
    ) => code === 'eligibility.view' && scope?.branchId === branches.B1;
    expect(keys(can)).not.toContain('services');
  });
});
