// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Grant, ScopeType } from '@point/shared';

import { SUMMARIES } from '../../../../../test/branch-fixtures';
import {
  EMPLOYEE_IDS,
  PEOPLE,
  assignmentOf,
  employeeOf,
} from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { meOf } from '../../../../../test/pos-fixtures';
import { json } from '../../../../../test/render';
import { B1, B3, EMPLOYEES, patternOf } from '../../../../../test/schedule-fixtures';

// add-schedule-patterns task 7.2 (part B3) — the Schedule tab is shown on the employee page "with a `schedule.*`
// code over one of the employee's branches" (AD-EMP-02 · AD-PERM-02 · design D9): Ma Hnin sees it on Ko Aung's
// page, a caller whose schedule grant is at another branch, or who holds only `employee.*` codes, does not.
// The page itself stays a 403 for a Barber (employee-screen.test.tsx), who reads his shifts under *My schedule*.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { EmployeeScreen } = await import('./employee-screen');

const grant = (code: string, branch: string): Grant => ({
  code,
  scope_type: ScopeType.BRANCHES,
  branch_ids: [branch],
});
const manager = (...extra: Grant[]) =>
  meOf({
    ...PEOPLE.hnin,
    grants: [grant('employee.view', B3), ...extra],
    branches_in_scope: [SUMMARIES.B3],
  });

const AUNG = employeeOf({ id: EMPLOYEE_IDS.E004 });
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search.current = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, {
    [`GET /api/v1/employees/${AUNG.id}`]: json(200, AUNG),
    [`GET /api/v1/employees/${AUNG.id}/branches`]: json(200, { items: AUNG.branches }),
    [`GET /api/v1/employees/${EMPLOYEES.aung}/schedule-pattern`]: json(
      200,
      patternOf(EMPLOYEES.aung, [1, 2, 3, 4, 5, 6]),
    ),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

describe('add-schedule-patterns · scheduling · The Schedule tab on the employee page — who sees it', () => {
  it('Scenario: Ma Hnin (schedule.view and schedule.update at B3) sees Schedule between Branches and the rest, and opens it', async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, {
      me: manager(grant('schedule.view', B3), grant('schedule.update', B3)),
    });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles', 'Schedule']);
    fireEvent.click(screen.getByTestId('employee-tab-schedule'));
    expect(await screen.findByTestId('employee-schedule-tab')).toBeTruthy();
    expect(await screen.findByTestId('pattern-editor')).toBeTruthy();
  });

  it('Scenario: A caller with only employee codes has no Schedule tab', async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: manager() });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles']);
    expect(screen.queryByTestId('employee-tab-schedule')).toBeNull();
  });

  it('Scenario: A schedule grant at another branch than the employee’s does not show the tab', async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, {
      me: manager(grant('schedule.view', B1)),
    });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles']);
  });

  it('Scenario: An employee with no active branch shows the tab to nobody (a pattern needs a branch)', async () => {
    const lin = employeeOf({
      id: EMPLOYEE_IDS.E006,
      branches: [assignmentOf(SUMMARIES.B3, { to: '2026-09-30' })],
    });
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${lin.id}`]: json(200, lin),
      [`GET /api/v1/employees/${lin.id}/branches`]: json(200, { items: lin.branches }),
    });
    renderPos(<EmployeeScreen id={lin.id} />, {
      me: manager(grant('schedule.view', B3)),
    });
    await screen.findByTestId('employee-header');
    expect(screen.queryByTestId('employee-tab-schedule')).toBeNull();
  });
});
