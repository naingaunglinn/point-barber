// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ALL_EMPLOYEES,
  B3_EMPLOYEES,
  EMPLOYEES,
  PEOPLE,
  listItemOf,
} from '../../../../test/employee-fixtures';
import { PICKED, PICKER_ROLES } from '../../../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { mockViewport } from '../../../../test/viewport';

// add-employee-management task 9.4 — "The employee list is a table on a laptop and cards on a phone with
// search, filters and paging" (AD-EMP-01 · AD-LIST-01 / 02 / 05 / 06 · AD-CMP-05 · AD-STATE-01 … 04 · design
// D12) and the page guard of /employees (AD-PERM-02): U Kyaw Zin's nine rows with their badges, Ma Hnin's five
// cards without *New employee*, the search and the chips in the address, the empty and the failed answer.
const push = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { EmployeesScreen } = await import('./employees-screen');

const LIST = 'GET /api/v1/employees?limit=25';
const page = (items: readonly unknown[], nextCursor: string | null = null) =>
  json(200, { items, next_cursor: nextCursor, total: items.length });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  search.current = '';
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  // Unmount first: an effect that runs after the stubs are gone would find no `matchMedia`.
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const rowOf = (code: string) =>
  within(screen.getByTestId(`employee-row-${code}`).closest('tr') as HTMLElement);

describe('The employee list — the table', () => {
  it('Scenario: Admin on a laptop — 9 rows; Ko Naing is Disabled and Inactive (muted), Ma Thida Invited (info), New employee is shown', async () => {
    routeFetch(fetchMock, { [LIST]: page(ALL_EMPLOYEES) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toStrictEqual([
      'Name',
      'Code',
      'Branches',
      'Roles',
      'Login',
      'Status',
    ]);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(10);
    const naing = rowOf('E009');
    const login = naing.getByText('Disabled');
    expect(login.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe('muted');
    const status = naing.getByText('Inactive');
    expect(status.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe('muted');
    const invited = rowOf('E008').getByText('Invited');
    expect(invited.closest('[data-slot="status-badge"]')?.getAttribute('data-tone')).toBe('info');
    expect(screen.getByTestId('employee-new')).toBeTruthy();
  });

  it('shows the name in the current language, the branch codes and the role names', async () => {
    routeFetch(fetchMock, { [LIST]: page([EMPLOYEES.E001, EMPLOYEES.E009]) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    expect(
      rowOf('E001')
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toStrictEqual(['U Kyaw Zin', 'E001', 'B1, B2, B3', 'Admin', 'Active', 'Active']);
    // A person with no assignment and no role shows a dash, never an empty cell.
    expect(
      rowOf('E009')
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toStrictEqual(['Ko Naing', 'E009', '–', 'Barber', 'Disabled', 'Inactive']);
  });

  it('falls back to the Myanmar name when there is no English name (AD-L10N-03)', async () => {
    routeFetch(fetchMock, { [LIST]: page([listItemOf({ name_en: null })]) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    expect((await screen.findByTestId('employee-row-E004')).textContent).toBe('ကိုအောင်');
  });

  it('a row opens the employee page', async () => {
    routeFetch(fetchMock, { [LIST]: page([EMPLOYEES.E004]) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('employee-row-E004'));
    expect(push).toHaveBeenCalledWith(`/employees/${EMPLOYEES.E004.id}`);
  });

  it('Scenario: Searching — `thida` puts ?q=thida in the address, one row is shown and Clear all removes the filter', async () => {
    routeFetch(fetchMock, {
      [LIST]: page(ALL_EMPLOYEES),
      'GET /api/v1/employees?q=thida&limit=25': page([EMPLOYEES.E008]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    type(screen.getByRole('searchbox', { name: 'Name, phone or code' }), 'thida');
    await vi.waitFor(() => expect(screen.queryByTestId('employee-row-E001')).toBeNull());
    expect(screen.getByTestId('employee-row-E008')).toBeTruthy();
    expect(window.location.search).toBe('?q=thida');
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    await screen.findByTestId('employee-row-E001');
    expect(window.location.search).toBe('');
  });

  it('the status chips and the login chips are sent to the API and kept in the address; a login chip replaces the other', async () => {
    routeFetch(fetchMock, {
      [LIST]: page(ALL_EMPLOYEES),
      'GET /api/v1/employees?status=0&limit=25': page([EMPLOYEES.E009]),
      'GET /api/v1/employees?status=0&login_status=0&limit=25': page([EMPLOYEES.E009]),
      'GET /api/v1/employees?status=0&login_status=2&limit=25': page([]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    fireEvent.click(screen.getByRole('button', { name: 'Inactive' }));
    await vi.waitFor(() => expect(screen.queryByTestId('employee-row-E001')).toBeNull());
    const login = within(screen.getByTestId('employee-filter-login'));
    fireEvent.click(login.getByRole('button', { name: 'Disabled' }));
    await vi.waitFor(() =>
      expect(requests()).toContain('GET /api/v1/employees?status=0&login_status=0&limit=25'),
    );
    fireEvent.click(login.getByRole('button', { name: 'Invited' }));
    await vi.waitFor(() =>
      expect(requests()).toContain('GET /api/v1/employees?status=0&login_status=2&limit=25'),
    );
    expect(login.getByRole('button', { name: 'Disabled' }).getAttribute('aria-pressed')).toBe(
      'false',
    );
    expect(window.location.search).toBe('?status=0&login_status=2');
  });

  it("the branch choice offers All branches and the branches of the caller's scope, sends branch_id and keeps it in the address", async () => {
    const b3 = PEOPLE.kyawZin.branches_in_scope[2];
    routeFetch(fetchMock, {
      [LIST]: page(ALL_EMPLOYEES),
      [`GET /api/v1/employees?branch_id=${b3?.id}&limit=25`]: page(B3_EMPLOYEES),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    const choice = within(screen.getByTestId('employee-filter-branch'));
    expect(choice.getAllByRole('button').map((button) => button.textContent)).toStrictEqual([
      'All branches',
      'Point 1.0',
      'Point 2.0',
      'Point 3.0',
    ]);
    expect(choice.getByRole('button', { name: 'All branches' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(choice.getByRole('button', { name: 'Point 3.0' }));
    await vi.waitFor(() => expect(screen.queryByTestId('employee-row-E003')).toBeNull());
    expect(window.location.search).toBe(`?branch_id=${b3?.id}`);
    fireEvent.click(choice.getByRole('button', { name: 'All branches' }));
    await screen.findByTestId('employee-row-E003');
    expect(window.location.search).toBe('');
  });

  it('opens with the filters of the address', async () => {
    search.current = 'q=thida&status=1&login_status=2';
    routeFetch(fetchMock, {
      'GET /api/v1/employees?q=thida&status=1&login_status=2&limit=25': page([EMPLOYEES.E008]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E008');
    expect(
      screen.getByRole('searchbox', { name: 'Name, phone or code' }).getAttribute('value'),
    ).toBe('thida');
  });
});

describe('The employee list — cards, who sees New employee, empty, failed, paging', () => {
  it('Scenario: Phone cards — Ma Hnin sees 5 cards with name, code, branch codes and badges and no New employee', async () => {
    mockViewport(360);
    routeFetch(fetchMock, { [LIST]: page(B3_EMPLOYEES) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.hnin });
    await screen.findByTestId('employee-row-E004');
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByTestId('employee-new')).toBeNull();
    const card = within(screen.getByTestId('employee-row-E004').closest('li') as HTMLElement);
    expect(card.getByText('E004 · B3')).toBeTruthy();
    expect(card.getAllByText('Active')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('employee-row-E004'));
    expect(push).toHaveBeenCalledWith(`/employees/${EMPLOYEES.E004.id}`);
  });

  it('New employee opens the form for the holder of employee.create', async () => {
    routeFetch(fetchMock, { [LIST]: page([EMPLOYEES.E004]) });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E004');
    fireEvent.click(screen.getByTestId('employee-new'));
    expect(push).toHaveBeenCalledWith('/employees/new');
  });

  it('Scenario: The empty result — the message is shown and the controls stay', async () => {
    routeFetch(fetchMock, {
      [LIST]: page(ALL_EMPLOYEES),
      'GET /api/v1/employees?q=zzz&limit=25': page([]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    type(screen.getByRole('searchbox', { name: 'Name, phone or code' }), 'zzz');
    expect(await screen.findByText('No employees match this filter.')).toBeTruthy();
    expect(screen.getByRole('searchbox', { name: 'Name, phone or code' })).toBeTruthy();
    expect(screen.getByTestId('employee-filter-login')).toBeTruthy();
  });

  it('Scenario: Loading and failure — a skeleton after 400 ms, then the error state with Retry and the error id', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let answer: () => Promise<Response> = () =>
        new Promise((resolve) =>
          setTimeout(
            () =>
              resolve(json(500, problem(500, 'internal_error', { request_id: 'req-7788-aaaa' }))),
            600,
          ),
        );
      routeFetch(fetchMock, { [LIST]: () => answer() });
      renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
      expect(document.querySelector('[data-slot="skeleton"]')).toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(450);
      });
      expect(document.querySelector('[data-slot="skeleton"]')).not.toBeNull();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      const retry = await screen.findByRole('button', { name: 'Retry' });
      expect(screen.getByText(/req-7788/)).toBeTruthy();
      answer = () => Promise.resolve(page([EMPLOYEES.E004]));
      await act(async () => {
        fireEvent.click(retry);
      });
      await screen.findByTestId('employee-row-E004');
    } finally {
      vi.useRealTimers();
    }
  });

  it('pages 25 rows at a time: Next sends the cursor', async () => {
    const rows = Array.from({ length: 25 }, (_, n) =>
      listItemOf({
        id: `0199a3f2-0000-7000-8003-0000000001${String(n).padStart(2, '0')}`,
        employee_code: `P${String(n + 1).padStart(3, '0')}`,
      }),
    );
    routeFetch(fetchMock, {
      [LIST]: page(rows, 'CURSOR1'),
      'GET /api/v1/employees?limit=25&cursor=CURSOR1': page([EMPLOYEES.E009]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-P001');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByTestId('employee-row-E009');
    expect(screen.queryByTestId('employee-row-P001')).toBeNull();
  });

  it('Scenario: A Barber — the forbidden page and no request', () => {
    renderPos(<EmployeesScreen />, { me: PEOPLE.aung });
    expect(screen.getByTestId('refused-page').textContent).toContain(
      "You don't have access to this page. Ask an admin if you need it.",
    );
    expect(requests()).toStrictEqual([]);
  });
});

describe('add-role-permission-matrix · the role select of the list (task 9.3 / 9.4)', () => {
  const ROLES_LIST = 'GET /api/v1/roles';

  it('Scenario: Filter by Barber — ?role_id=<Barber> goes to the address and to the request, and Clear all removes it', async () => {
    const barber = PICKED.barber.id;
    routeFetch(fetchMock, {
      [LIST]: page(ALL_EMPLOYEES),
      [ROLES_LIST]: json(200, { items: PICKER_ROLES }),
      [`GET /api/v1/employees?role_id=${barber}&limit=25`]: page([EMPLOYEES.E004, EMPLOYEES.E005]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E001');
    fireEvent.click(await screen.findByTestId(`employee-role-${barber}`));
    await waitFor(() => expect(screen.queryByTestId('employee-row-E001')).toBeNull());
    expect(screen.getByTestId('employee-row-E004')).toBeTruthy();
    expect(screen.getByTestId('employee-row-E005')).toBeTruthy();
    expect(window.location.search).toBe(`?role_id=${barber}`);
    fireEvent.click(screen.getByTestId('employee-role-all'));
    await screen.findByTestId('employee-row-E001');
    expect(window.location.search).toBe('');
  });

  it('Scenario: the address ?role_id= starts with the role chosen', async () => {
    const barber = PICKED.barber.id;
    search.current = `role_id=${barber}`;
    routeFetch(fetchMock, {
      [ROLES_LIST]: json(200, { items: PICKER_ROLES }),
      [`GET /api/v1/employees?role_id=${barber}&limit=25`]: page([EMPLOYEES.E004]),
    });
    renderPos(<EmployeesScreen />, { me: PEOPLE.kyawZin });
    await screen.findByTestId('employee-row-E004');
    expect(
      (await screen.findByTestId(`employee-role-${barber}`)).getAttribute('aria-checked'),
    ).toBe('true');
  });

  it('Scenario: a caller with neither role.view nor employee.view sees no role select', async () => {
    const onlyDocuments = {
      ...PEOPLE.documents,
      grants: PEOPLE.documents.grants.filter((grant) => grant.code === 'employee.documents'),
    };
    routeFetch(fetchMock, { [LIST]: page([]), [ROLES_LIST]: json(200, { items: PICKER_ROLES }) });
    renderPos(<EmployeesScreen />, { me: onlyDocuments });
    await screen.findByTestId('employee-list');
    expect(screen.queryByTestId('employee-role-filter')).toBeNull();
  });
});
