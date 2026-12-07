import { describe, expect, it } from 'vitest';

import type { EligibilityRow } from '@point/shared';
import { FIXTURE_IDS } from '@point/shared/testing';

import { groupByBranch, holdsEligibilityForEmployee } from './employee-services';

// add-service-eligibility task 5.1 / 5.2 — the Services tab's two rules that need no screen: which rows form
// a branch's section (the API's order is kept — branch code, catalogue order, `effective_from`) and who may see
// the tab (an `eligibility.*` code covering one of the employee's branches — AD-EMP-02 · AD-PERM-02).
const { branches, employees, services } = FIXTURE_IDS;

const row = (branch: string, service: string, from: string, to: string | null = null) =>
  ({
    employee_id: employees.E004,
    branch_id: branch,
    service_id: service,
    home_allowed: false,
    effective_from: from,
    effective_to: to,
  }) satisfies EligibilityRow;

describe('groupByBranch', () => {
  it('groups the rows by branch in the order the API sent them, each branch once', () => {
    const rows = [
      row(branches.B1, services.HAIRCUT, '2026-09-01'),
      row(branches.B1, services.SHAVE, '2026-09-01'),
      row(branches.B3, services.HAIRCUT, '2026-09-01'),
    ];
    expect(groupByBranch(rows).map((group) => [group.branch_id, group.rows.length])).toStrictEqual([
      [branches.B1, 2],
      [branches.B3, 1],
    ]);
  });

  it('keeps the two rows of one service (history) next to each other, oldest first', () => {
    const rows = [
      row(branches.B3, services.HAIRCUT, '2026-09-01', '2026-10-04'),
      row(branches.B3, services.HAIRCUT, '2026-10-05'),
      row(branches.B3, services.SHAVE, '2026-09-01'),
    ];
    const [group] = groupByBranch(rows);
    expect(group?.rows.map((r) => [r.service_id, r.effective_from])).toStrictEqual([
      [services.HAIRCUT, '2026-09-01'],
      [services.HAIRCUT, '2026-10-05'],
      [services.SHAVE, '2026-09-01'],
    ]);
  });

  it('is empty for no rows', () => {
    expect(groupByBranch([])).toStrictEqual([]);
  });
});

describe('holdsEligibilityForEmployee', () => {
  const grants =
    (held: Record<string, string[]>) =>
    (
      code: string,
      scope?: { readonly branchId?: string | undefined; readonly level?: 'company' | undefined },
    ) =>
      scope?.branchId !== undefined && (held[code] ?? []).includes(scope.branchId);

  it('is true for an eligibility code that covers one of the employee branches', () => {
    expect(
      holdsEligibilityForEmployee(grants({ 'eligibility.view': [branches.B3] }), [branches.B3]),
    ).toBe(true);
    expect(
      holdsEligibilityForEmployee(grants({ 'eligibility.update': [branches.B3] }), [
        branches.B1,
        branches.B3,
      ]),
    ).toBe(true);
  });

  it('is false for a branch the employee is not at, another code, or no active branch', () => {
    expect(
      holdsEligibilityForEmployee(grants({ 'eligibility.view': [branches.B1] }), [branches.B3]),
    ).toBe(false);
    expect(
      holdsEligibilityForEmployee(grants({ 'employee.view': [branches.B3] }), [branches.B3]),
    ).toBe(false);
    expect(holdsEligibilityForEmployee(grants({ 'eligibility.view': [branches.B3] }), [])).toBe(
      false,
    );
  });
});
