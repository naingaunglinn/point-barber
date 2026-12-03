// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BranchStatus, type BranchAssignment } from '@point/shared';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS, PEOPLE, assignmentOf, employeeOf } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';

// add-employee-management task 10.3 — "The Branches tab shows the whole assignment history and adds or ends an
// assignment" (AD-EMP-02 · D-EMP-01 · P1.EMP.06 / 07 / 08 · AD-PERM-04 · spec-fixtures 05/Oct/2026 10:42 AM MMT):
// Ko Lin's empty tab and *Add branch* with B3, Ko Naing's history row with no *End*, ending Ko Min's B3 with the
// booking warning under the row, and the read-only view for the seed Manager.
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock('@point/ui', async (importOriginal) => {
  const ui = await importOriginal<typeof import('@point/ui')>();
  return { ...ui, toast: { ...ui.toast, success: toastSuccess } };
});

const { BranchesTab } = await import('./BranchesTab');

const KO_LIN = employeeOf({
  id: '0199a3f2-0000-7000-8003-00000000e010',
  employee_code: 'E010',
  name_mm: 'ကိုလင်း',
  name_en: 'Ko Lin',
  branches: [],
});
const KO_MIN = employeeOf({ id: EMPLOYEE_IDS.E005, employee_code: 'E005', name_en: 'Ko Min' });
const KO_NAING = employeeOf({
  id: EMPLOYEE_IDS.E009,
  employee_code: 'E009',
  name_en: 'Ko Naing',
});
const KO_HTET = employeeOf({ id: EMPLOYEE_IDS.E006, employee_code: 'E006', name_en: 'Ko Htet' });

const BRANCHES = 'GET /api/v1/branches';
const branchList = json(200, {
  items: [SUMMARIES.B1, SUMMARIES.B2, SUMMARIES.B3],
});
const listOf = (employee: { id: string }, items: BranchAssignment[]) =>
  [`GET /api/v1/employees/${employee.id}/branches`, json(200, { items })] as const;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  toastSuccess.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => `${init?.method ?? 'GET'} ${String(url)}`);
const offered = () =>
  within(screen.getByTestId('branch-add-select'))
    .getAllByRole('radio')
    .map((radio) => radio.closest('label')?.textContent);
const rowText = (assignment: BranchAssignment) =>
  screen.getByTestId(`branch-row-${assignment.id}`).querySelector('span')?.textContent;
const type = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });

describe('The Branches tab — history', () => {
  it('Scenario: History — Ko Naing has one row "B3 · 01/Sep/2026 – 30/Sep/2026" and no End button', async () => {
    const ended = assignmentOf(SUMMARIES.B3, { from: '2026-09-01', to: '2026-09-30' });
    routeFetch(fetchMock, {
      [listOf(KO_NAING, [ended])[0]]: listOf(KO_NAING, [ended])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_NAING} />, { me: PEOPLE.kyawZin });
    await screen.findByTestId(`branch-row-${ended.id}`);
    expect(rowText(ended)).toBe('B3 · 01/Sep/2026 – 30/Sep/2026');
    expect(screen.queryByTestId(`branch-end-${ended.id}`)).toBeNull();
  });

  it('lists the open assignments first, then the ended ones', async () => {
    const ended = assignmentOf(SUMMARIES.B3, {
      id: '0199a3f2-0000-7000-800d-000000000001',
      from: '2026-08-01',
      to: '2026-08-31',
    });
    const open = assignmentOf(SUMMARIES.B3, {
      id: '0199a3f2-0000-7000-800d-000000000002',
      from: '2026-10-05',
    });
    routeFetch(fetchMock, {
      [listOf(KO_NAING, [ended, open])[0]]: listOf(KO_NAING, [ended, open])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_NAING} />, { me: PEOPLE.hnin });
    await screen.findByTestId(`branch-row-${open.id}`);
    const rows = screen
      .getAllByTestId(/^branch-row-/)
      .map((row) => row.getAttribute('data-testid'));
    expect(rows).toStrictEqual([`branch-row-${open.id}`, `branch-row-${ended.id}`]);
    expect(rowText(open)).toBe('B3 · 05/Oct/2026 – ');
  });

  it('Scenario: Read-only — Ma Hnin (seed Manager) sees the history and no Add branch or End', async () => {
    const open = assignmentOf(SUMMARIES.B3);
    routeFetch(fetchMock, {
      [listOf(KO_MIN, [open])[0]]: listOf(KO_MIN, [open])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.hnin });
    await screen.findByTestId(`branch-row-${open.id}`);
    expect(screen.queryByTestId('branch-add')).toBeNull();
    expect(screen.queryByTestId(`branch-end-${open.id}`)).toBeNull();
  });

  it('an employee with no assignment shows the empty text', async () => {
    routeFetch(fetchMock, {
      [listOf(KO_LIN, [])[0]]: listOf(KO_LIN, [])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_LIN} />, { me: PEOPLE.hnin });
    expect((await screen.findByTestId('employee-branches-empty')).textContent).toBe(
      'No branch assignments yet.',
    );
  });

  it('a failed read shows the error state with Retry', async () => {
    let answer = json(500, problem(500, 'internal_error'));
    const [path] = listOf(KO_MIN, []);
    routeFetch(fetchMock, { [path]: () => answer, [BRANCHES]: branchList });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.kyawZin });
    const retry = await screen.findByRole('button', { name: 'Retry' });
    answer = json(200, { items: [] });
    fireEvent.click(retry);
    await screen.findByTestId('employee-branches-empty');
  });
});

describe('The Branches tab — Add branch', () => {
  it('Scenario: Ko Lin gets B3 — the empty tab offers Add branch, choosing B3 with From 05/Oct/2026 sends the body, the row appears and the toast is shown', async () => {
    let items: BranchAssignment[] = [];
    const added = assignmentOf(SUMMARIES.B3, { from: '2026-10-05' });
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${KO_LIN.id}/branches`]: () => json(200, { items }),
      [BRANCHES]: branchList,
      [`POST /api/v1/employees/${KO_LIN.id}/branches`]: () => {
        items = [added];
        return json(201, added);
      },
    });
    renderPos(<BranchesTab employee={KO_LIN} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('branch-add'));
    expect(offered()).toStrictEqual(['Point 1.0', 'Point 2.0', 'Point 3.0']);
    fireEvent.click(screen.getByRole('radio', { name: 'Point 3.0' }));
    fireEvent.click(screen.getByTestId('branch-add-save'));
    await screen.findByTestId(`branch-row-${added.id}`);
    expect(rowText(added)).toBe('B3 · 05/Oct/2026 – ');
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toStrictEqual({
      branch_id: SUMMARIES.B3.id,
      effective_from: '2026-10-05',
    });
    expect(toastSuccess).toHaveBeenCalledWith('Saved');
    expect(screen.queryByTestId('branch-add-form')).toBeNull();
  });

  it('offers only the active branches the grant covers where the employee has no open assignment', async () => {
    const open = assignmentOf(SUMMARIES.B3);
    routeFetch(fetchMock, {
      [listOf(KO_MIN, [open])[0]]: listOf(KO_MIN, [open])[1],
      [BRANCHES]: json(200, {
        items: [SUMMARIES.B1, { ...SUMMARIES.B2, status: BranchStatus.INACTIVE }, SUMMARIES.B3],
      }),
    });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('branch-add'));
    expect(offered()).toStrictEqual(['Point 1.0']);
  });

  it('a "Staff editor" of B3 may add B3 to a barber she reaches but is offered no other branch (AD-PERM-04)', async () => {
    const open = assignmentOf(SUMMARIES.B1);
    routeFetch(fetchMock, {
      [listOf(KO_HTET, [open])[0]]: listOf(KO_HTET, [open])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_HTET} />, { me: PEOPLE.editor });
    await screen.findByTestId(`branch-row-${open.id}`);
    // Ko Htet works at B1 only: her B3 scope covers B3 but does not overlap his active set, so no Add branch.
    expect(screen.queryByTestId('branch-add')).toBeNull();
    // …and no End on his B1 row, which her grant does not cover.
    expect(screen.queryByTestId(`branch-end-${open.id}`)).toBeNull();
  });

  it('a refusal of the API is shown in the form and the typed values stay', async () => {
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${KO_LIN.id}/branches`]: json(200, { items: [] }),
      [BRANCHES]: branchList,
      [`POST /api/v1/employees/${KO_LIN.id}/branches`]: json(409, problem(409, 'already_exists')),
    });
    renderPos(<BranchesTab employee={KO_LIN} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('branch-add'));
    fireEvent.click(screen.getByRole('radio', { name: 'Point 2.0' }));
    fireEvent.click(screen.getByTestId('branch-add-save'));
    await screen.findByRole('alert');
    expect(screen.getByRole('radio', { name: 'Point 2.0' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    expect(toastSuccess).not.toHaveBeenCalled();
  });
});

describe('The Branches tab — End', () => {
  it('Scenario: Ending with bookings — Ko Min\'s B3 ended on 31/Oct/2026 shows "B3 · 01/Sep/2026 – 31/Oct/2026" and the 02/Nov booking under the row', async () => {
    const open = assignmentOf(SUMMARIES.B3);
    const ended = { ...open, effective_to: '2026-10-31' };
    let items = [open];
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${KO_MIN.id}/branches`]: () => json(200, { items }),
      [BRANCHES]: branchList,
      [`POST /api/v1/employees/${KO_MIN.id}/branches/${open.id}/end`]: () => {
        items = [ended];
        return json(200, {
          ...ended,
          warnings: [
            {
              code: 'future_bookings',
              items: [
                {
                  id: '0199a3f2-0000-7000-800e-000000000001',
                  starts_at: '2026-11-02T10:00:00+06:30',
                  customer_name: 'Ma Su',
                },
              ],
            },
          ],
        });
      },
    });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.editor });
    fireEvent.click(await screen.findByTestId(`branch-end-${open.id}`));
    // Last day defaults to today (05/Oct/2026); the admin types 31/Oct/2026.
    const lastDay = screen.getByRole('textbox', { name: 'Last day' });
    expect(lastDay.getAttribute('value')).toBe('05/Oct/2026');
    type(lastDay, '31/10/2026');
    fireEvent.blur(lastDay);
    fireEvent.click(screen.getByTestId(`branch-end-save-${open.id}`));
    await waitFor(() => expect(rowText(open)).toBe('B3 · 01/Sep/2026 – 31/Oct/2026'));
    const warning = await screen.findByTestId(`branch-warnings-${open.id}`);
    expect(warning.textContent).toContain('These bookings still need another barber:');
    expect(within(warning).getByRole('listitem').textContent).toBe('02/Nov/2026 10:00 AM · Ma Su');
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toStrictEqual({ effective_to: '2026-10-31' });
    expect(toastSuccess).toHaveBeenCalledWith('Saved');
    expect(screen.queryByTestId(`branch-end-${open.id}`)).toBeNull();
    expect(requests().filter((r) => r.startsWith('POST'))).toHaveLength(1);
  });

  it('ending with no later booking lists nothing under the row', async () => {
    const open = assignmentOf(SUMMARIES.B3);
    const ended = { ...open, effective_to: '2026-10-05' };
    let items = [open];
    routeFetch(fetchMock, {
      [`GET /api/v1/employees/${KO_MIN.id}/branches`]: () => json(200, { items }),
      [BRANCHES]: branchList,
      [`POST /api/v1/employees/${KO_MIN.id}/branches/${open.id}/end`]: () => {
        items = [ended];
        return json(200, { ...ended, warnings: [] });
      },
    });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId(`branch-end-${open.id}`));
    fireEvent.click(screen.getByTestId(`branch-end-save-${open.id}`));
    await waitFor(() => expect(rowText(open)).toBe('B3 · 01/Sep/2026 – 05/Oct/2026'));
    expect(screen.queryByTestId(`branch-warnings-${open.id}`)).toBeNull();
  });

  it('Cancel closes the form without a request', async () => {
    const open = assignmentOf(SUMMARIES.B3);
    routeFetch(fetchMock, {
      [listOf(KO_MIN, [open])[0]]: listOf(KO_MIN, [open])[1],
      [BRANCHES]: branchList,
    });
    renderPos(<BranchesTab employee={KO_MIN} />, { me: PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId(`branch-end-${open.id}`));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId(`branch-end-${open.id}`)).toBeTruthy();
    expect(requests().filter((r) => r.startsWith('POST'))).toStrictEqual([]);
  });
});
