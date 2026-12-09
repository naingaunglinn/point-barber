// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EmployeeStatus, UserStatus } from '@point/shared';

import { SUMMARIES } from '../../../../../test/branch-fixtures';
import {
  EMPLOYEE_IDS,
  PEOPLE,
  assignmentOf,
  employeeOf,
} from '../../../../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../../../../test/pos-render';
import { json, problem } from '../../../../../test/render';

// add-employee-management task 10.1 — "The employee page has the tabs the caller may use and a header with the
// status" (AD-EMP-02 · AD-DET-01 / 02 · AD-CMP-05 · AD-PERM-02 · AD-STATE-04 · design D12): the admin's three tabs,
// the seed Manager's two, `?tab=` and its fallback, the 403 page for a Barber (also for his own id) before any
// request, the 404 page outside the scope, and a tab another change registers later.
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { EmployeeScreen } = await import('./employee-screen');
const { registerEmployeeTab } = await import('../../../../../lib/employees/registry');

// A later change's tab: order 5, only for employees of B3 (spec scenario "The registry").
registerEmployeeTab({
  key: 'later',
  labelKey: 'employee.tab.branches',
  order: 5,
  visible: ({ employee }) => employee.branch_ids.includes(SUMMARIES.B3.id),
  content: () => <div data-testid="later-panel" />,
});

const AUNG = employeeOf();
const HTET = employeeOf({
  id: EMPLOYEE_IDS.E006,
  employee_code: 'E006',
  name_mm: 'ကိုထက်',
  name_en: 'Ko Htet',
  branches: [assignmentOf(SUMMARIES.B1)],
});
const NAING = employeeOf({
  id: EMPLOYEE_IDS.E009,
  employee_code: 'E009',
  name_mm: 'ကိုနိုင်',
  name_en: 'Ko Naing',
  status: EmployeeStatus.INACTIVE,
  user: { ...AUNG.user, id: '0199a3f2-0000-7000-8002-00000000e009', status: UserStatus.DISABLED },
  branches: [assignmentOf(SUMMARIES.B3, { to: '2026-09-30' })],
});

const detail = (employee: ReturnType<typeof employeeOf>) => `GET /api/v1/employees/${employee.id}`;
const branchesOf = (employee: ReturnType<typeof employeeOf>) =>
  `GET /api/v1/employees/${employee.id}/branches`;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  search.current = '';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);
const routes = (...employees: ReturnType<typeof employeeOf>[]) =>
  Object.fromEntries(
    employees.flatMap((employee) => [
      [detail(employee), json(200, employee)],
      [branchesOf(employee), json(200, { items: employee.branches })],
    ]),
  );

describe('The employee page — the header and the tabs', () => {
  it('Scenario: The admin sees the tabs Profile, Branches, Roles and Access in that order, and "Ko Aung · E004" with the badge Active (success)', async () => {
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    // Ko Aung is of B3, so the tab registered for B3 employees is there too, between Branches and Access.
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles', 'Branches', 'Access']);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Ko Aung');
    expect(document.title).toBe('Ko Aung · E004');
    const header = within(screen.getByTestId('employee-header'));
    expect(header.getByText('E004')).toBeTruthy();
    const status = within(screen.getByTestId('employee-status-badge')).getByText('Active');
    expect(status.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe('success');
    const login = within(screen.getByTestId('employee-login-badge')).getByText('Active');
    expect(login.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe('success');
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
  });

  it('shows the Myanmar name when the UI language is Myanmar, and the badges of an inactive, disabled person (muted)', async () => {
    routeFetch(fetchMock, routes(NAING));
    renderPos(<EmployeeScreen id={NAING.id} />, { me: PEOPLE.kyawZin, locale: 'my' });
    await screen.findByTestId('employee-header');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('ကိုနိုင်');
  });

  it('muted badges for Ko Naing — Inactive and Disabled', async () => {
    routeFetch(fetchMock, routes(NAING));
    renderPos(<EmployeeScreen id={NAING.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    const tone = (testId: string, text: string) =>
      within(screen.getByTestId(testId))
        .getByText(text)
        .closest('[data-slot="status-badge"]')
        ?.getAttribute('data-tone');
    expect(tone('employee-status-badge', 'Inactive')).toBe('muted');
    expect(tone('employee-login-badge', 'Disabled')).toBe('muted');
  });

  it('Scenario: The seed Manager has no Access tab — Profile, Branches and Roles, and `?tab=access` shows the first tab', async () => {
    search.current = 'tab=access';
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles', 'Branches']);
    expect(screen.queryByTestId('employee-tab-access')).toBeNull();
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
  });

  it('opens the tab of the address, and a click on a tab writes it into the address (kept on reload)', async () => {
    search.current = 'tab=branches';
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    expect(screen.getByTestId('employee-tab-branches').getAttribute('aria-selected')).toBe('true');
    await screen.findByTestId('employee-branches');
    fireEvent.click(screen.getByTestId('employee-tab-profile'));
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
    expect(window.location.search).toBe('?tab=profile');
    expect(screen.getByTestId('employee-profile-form')).toBeTruthy();
  });

  it('arrow keys move between the tabs', async () => {
    routeFetch(fetchMock, routes(AUNG));
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    fireEvent.keyDown(screen.getByTestId('employee-tab-profile'), { key: 'ArrowRight' });
    expect(screen.getByTestId('employee-tab-branches').getAttribute('aria-selected')).toBe('true');
    fireEvent.keyDown(screen.getByTestId('employee-tab-branches'), { key: 'ArrowLeft' });
    expect(screen.getByTestId('employee-tab-profile').getAttribute('aria-selected')).toBe('true');
  });

  it('Scenario: The registry — a later tab with order 5 shows only for employees of B3, and registering a key twice throws', async () => {
    routeFetch(fetchMock, routes(HTET));
    renderPos(<EmployeeScreen id={HTET.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toStrictEqual(['Profile', 'Branches', 'Roles', 'Access']);
    expect(() =>
      registerEmployeeTab({
        key: 'profile',
        labelKey: 'employee.tab.profile',
        order: 1,
        visible: () => true,
        content: () => null,
      }),
    ).toThrow('"profile" is registered twice');
  });
});

describe("The employee page — Access is for a holder of employee.access_update in the employee's scope", () => {
  it('"Staff editor" at B3 sees Access for Ko Aung (B3) and not for Ko Htet (B1 only)', async () => {
    routeFetch(fetchMock, routes(AUNG, HTET));
    const { unmount } = renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toContain('Access');
    unmount();
    renderPos(<EmployeeScreen id={HTET.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-header');
    expect(tabNames()).not.toContain('Access');
  });

  it('an employee with no active assignment (Ko Naing) is reached by company scope only — the admin sees Access, "Staff editor" does not', async () => {
    routeFetch(fetchMock, routes(NAING));
    const { unmount } = renderPos(<EmployeeScreen id={NAING.id} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-header');
    expect(tabNames()).toContain('Access');
    unmount();
    renderPos(<EmployeeScreen id={NAING.id} />, { me: PEOPLE.editor });
    await screen.findByTestId('employee-header');
    expect(tabNames()).not.toContain('Access');
  });
});

describe('The employee page — refusals and failures', () => {
  it("Scenario: Outside the scope — Ma Hnin opens Ko Htet's page and the 404 page is shown", async () => {
    routeFetch(fetchMock, {
      [detail(HTET)]: json(404, problem(404, 'not_found')),
    });
    renderPos(<EmployeeScreen id={HTET.id} />, { me: PEOPLE.hnin });
    const refused = await screen.findByTestId('refused-page');
    expect(refused.textContent).toContain("This item doesn't exist or was archived.");
    expect(within(refused).getByRole('link', { name: 'Home' })).toBeTruthy();
  });

  it("Scenario: A barber has no way in — Ko Aung types Ko Min's address or his own: the 403 page, and no request", () => {
    for (const id of [EMPLOYEE_IDS.E005, PEOPLE.aung.employee.id]) {
      const { unmount } = renderPos(<EmployeeScreen id={id} />, { me: PEOPLE.aung });
      expect(screen.getByTestId('refused-page').textContent).toContain(
        "You don't have access to this page. Ask an admin if you need it.",
      );
      unmount();
    }
    expect(requests()).toStrictEqual([]);
  });

  it('a failed load shows the error state with Retry', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    routeFetch(fetchMock, { ...routes(AUNG), [detail(AUNG)]: () => answer });
    renderPos(<EmployeeScreen id={AUNG.id} />, { me: PEOPLE.kyawZin });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, AUNG);
    fireEvent.click(retry);
    await screen.findByTestId('employee-header');
  });
});
