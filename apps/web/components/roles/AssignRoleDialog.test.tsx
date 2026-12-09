// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ScopeType } from '@point/shared';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS } from '../../test/employee-fixtures';
import { ASSIGN_PEOPLE, PICKED, PICKER_ROLES } from '../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { AssignRoleDialog } from './AssignRoleDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 9.6 — "The assignment dialog offers only what the caller may give" (AD-PERM-02 ·
// AD-PERM-04 · AD-PERM-07 · P1.EMP.11 · P1-RULE-12): Ma Hnin's offer for Ko Min, the admin's, the branch list that
// follows the codes of the role ("Assigner"), *Assign* waiting for a tick, the hint, and the two answers of the API —
// 403 shows `roles.assign.forbidden` with the dialog open, 409 reloads without an error.
const MIN = EMPLOYEE_IDS.E005;
const ROLES_LIST = 'GET /api/v1/roles';
const ASSIGN = `POST /api/v1/employees/${MIN}/roles`;
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn();

beforeEach(() => {
  onClose.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const routes = (extra: Parameters<typeof routeFetch>[1] = {}) =>
  routeFetch(fetchMock, { [ROLES_LIST]: json(200, { items: PICKER_ROLES }), ...extra });
const open = (person: keyof typeof ASSIGN_PEOPLE) =>
  renderPos(
    <AssignRoleDialog employeeId={MIN} heldRoleIds={[PICKED.barber.id]} onClose={onClose} />,
    {
      me: ASSIGN_PEOPLE[person],
    },
  );
const offered = () =>
  within(screen.getByTestId('assign-role-select'))
    .getAllByRole('radio')
    .map((radio) => radio.getAttribute('data-testid'));
const writes = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([url]) => String(url));
const bodyOf = () => {
  const call = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST');
  return JSON.parse(String(call?.[1]?.body));
};

describe('add-role-permission-matrix · Assign role dialog', () => {
  it('Scenario: Ma Hnin offers Manager and "Team viewer" — not Admin, "Company editor" or Barber; no Whole company; B3 only', async () => {
    routes();
    open('hnin');
    await screen.findByTestId('assign-role-select');
    expect(offered()).toStrictEqual([
      `assign-role-${PICKED.manager.id}`,
      `assign-role-${PICKED.teamViewer.id}`,
    ]);
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.teamViewer.id}`));
    expect(screen.queryByTestId('assign-scope-company')).toBeNull();
    const branches = within(screen.getByTestId('assign-branches')).getAllByRole('checkbox');
    expect(branches.map((box) => box.getAttribute('data-testid'))).toStrictEqual([
      `assign-branch-${SUMMARIES.B3.id}`,
    ]);
    expect(branches.every((box) => box.getAttribute('aria-checked') !== 'true')).toBe(true);
    expect(screen.getByTestId('assign-hint').textContent).toBe(
      'With branch scope, company-wide items are view-only and private items give no access.',
    );
  });

  it('Scenario: the admin is offered every role Ko Min lacks, Whole company, and B1 B2 B3 unticked', async () => {
    routes();
    open('kyawZin');
    await screen.findByTestId('assign-role-select');
    expect(offered()).toStrictEqual(
      [PICKED.admin, PICKED.manager, PICKED.teamViewer, PICKED.companyEditor].map(
        (role) => `assign-role-${role.id}`,
      ),
    );
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.manager.id}`));
    expect(screen.getByTestId('assign-scope-company')).toBeTruthy();
    fireEvent.click(screen.getByTestId('assign-scope-branches'));
    const boxes = within(screen.getByTestId('assign-branches')).getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes.every((box) => box.getAttribute('aria-checked') !== 'true')).toBe(true);
  });

  it('Scenario: the branch list follows the codes of the role — "Assigner" gives "Team viewer" at B3, not B1', async () => {
    routes();
    open('assigner');
    await screen.findByTestId('assign-role-select');
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.teamViewer.id}`));
    expect(screen.queryByTestId(`assign-branch-${SUMMARIES.B1.id}`)).toBeNull();
    expect(screen.getByTestId(`assign-branch-${SUMMARIES.B3.id}`)).toBeTruthy();
  });

  it('Scenario: Assign waits for a ticked branch, then sends the role, the scope and the branch once', async () => {
    routes({ [ASSIGN]: json(201, { id: 'x' }) });
    open('hnin');
    await screen.findByTestId('assign-role-select');
    const submit = screen.getByTestId('assign-submit') as HTMLButtonElement;
    expect(submit.disabled).toBe(true);
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.teamViewer.id}`));
    expect((screen.getByTestId('assign-submit') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId(`assign-branch-${SUMMARIES.B3.id}`));
    expect((screen.getByTestId('assign-submit') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId('assign-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(writes()).toStrictEqual([`/api/v1/employees/${MIN}/roles`]);
    expect(bodyOf()).toStrictEqual({
      role_id: PICKED.teamViewer.id,
      scope_type: ScopeType.BRANCHES,
      branch_ids: [SUMMARIES.B3.id],
    });
  });

  it('Scenario: Whole company sends scope 1 with no branch list', async () => {
    routes({ [ASSIGN]: json(201, { id: 'x' }) });
    open('kyawZin');
    await screen.findByTestId('assign-role-select');
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.manager.id}`));
    fireEvent.click(screen.getByTestId('assign-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(bodyOf()).toStrictEqual({ role_id: PICKED.manager.id, scope_type: ScopeType.COMPANY });
  });

  it('Scenario: the API still decides — a 403 shows roles.assign.forbidden and the dialog stays open', async () => {
    routes({ [ASSIGN]: json(403, problem(403, 'forbidden')) });
    open('hnin');
    await screen.findByTestId('assign-role-select');
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.teamViewer.id}`));
    fireEvent.click(screen.getByTestId(`assign-branch-${SUMMARIES.B3.id}`));
    fireEvent.click(screen.getByTestId('assign-submit'));
    expect((await screen.findByTestId('assign-forbidden')).textContent).toBe(
      'You can only give roles and branches you hold yourself.',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Scenario: a 409 already_exists reloads the tab and closes without an error', async () => {
    routes({
      [ASSIGN]: json(409, problem(409, 'already_exists', { context: { field: 'role_id' } })),
      [`GET /api/v1/employees/${MIN}/roles`]: json(200, { items: [] }),
    });
    open('hnin');
    await screen.findByTestId('assign-role-select');
    fireEvent.click(screen.getByTestId(`assign-role-${PICKED.manager.id}`));
    fireEvent.click(screen.getByTestId(`assign-branch-${SUMMARIES.B3.id}`));
    fireEvent.click(screen.getByTestId('assign-submit'));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('assign-alert')).toBeNull();
    expect(screen.queryByTestId('assign-forbidden')).toBeNull();
  });

  it('Scenario: a caller who can give nothing sees the empty state', async () => {
    routes();
    open('aung');
    expect(await screen.findByText('There is no role you can give to this person.')).toBeTruthy();
    expect(screen.queryByTestId('assign-role-form')).toBeNull();
  });
});
