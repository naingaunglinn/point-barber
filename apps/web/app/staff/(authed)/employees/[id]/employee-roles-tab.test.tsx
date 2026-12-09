// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMPLOYEE_IDS, PEOPLE, employeeOf } from '../../../../../test/employee-fixtures';
import { PICKED, assignmentOf } from '../../../../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json } from '../../../../../test/render';
import { mockViewport } from '../../../../../test/viewport';

// add-role-permission-matrix task 9.1 / 9.2 — "The employee page has a Roles tab with one row per assignment"
// (AD-EMP-02 · registerEmployeeTab · ADR-012 A1-1): the tab is third, between Branches and the rest; a holder of any
// employee code with reach sees it (the admin, the seed Manager); a branch-scope holder of only `employee.documents`
// and a Barber have no page and so no tab.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { EmployeeScreen } = await import('./employee-screen');

const AUNG = employeeOf();
const BARBER = assignmentOf(PICKED.barber);
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  mockViewport(1280);
  search.current = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, {
    [`GET /api/v1/employees/${AUNG.id}`]: json(200, AUNG),
    [`GET /api/v1/employees/${AUNG.id}/branches`]: json(200, { items: AUNG.branches }),
    [`GET /api/v1/employees/${AUNG.id}/roles`]: json(200, { items: [BARBER] }),
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

describe('add-role-permission-matrix · the Roles tab of the employee page', () => {
  it('Scenario: the admin — Roles is third, and its tab lists the row of Ko Aung', async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    expect(tabNames().slice(0, 3)).toStrictEqual(['Profile', 'Branches', 'Roles']);
    fireEvent.click(screen.getByTestId('employee-tab-roles'));
    expect(await screen.findByTestId(`role-assignment-${BARBER.id}`)).toBeTruthy();
  });

  it('Scenario: the seed Manager (employee.view at B3) sees it for Ko Aung', async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-header');
    expect(screen.getByTestId('employee-tab-roles')).toBeTruthy();
  });

  it('Scenario: a branch-scope holder of only employee.documents — the page is the 403 page, no Roles tab', async () => {
    const onlyDocuments = {
      ...PEOPLE.viewerB3,
      grants: PEOPLE.viewerB3.grants.filter((grant) => grant.code === 'employee.documents'),
    };
    renderPos(<EmployeeScreen id={EMPLOYEE_IDS.E005} />, { me: onlyDocuments });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(screen.queryByTestId('employee-tab-roles')).toBeNull();
  });

  it("Scenario: a barber's own page — a 403 page, no Roles tab", async () => {
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.aung });
    expect(await screen.findByTestId('refused-page')).toBeTruthy();
    expect(screen.queryByTestId('employee-tab-roles')).toBeNull();
  });
});
