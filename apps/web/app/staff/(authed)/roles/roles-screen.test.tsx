// @vitest-environment jsdom
import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../../../test/pos-render';
import { json, problem } from '../../../../test/render';
import { PERMISSIONS, ROLE_PEOPLE, ROLES } from '../../../../test/fixtures/roles';
import { mockViewport } from '../../../../test/viewport';

// add-role-permission-matrix task 7.2 — "Team › Roles lists the roles for those who may see them" (AD-LIST-01 / 02 ·
// AD-CMP-05 · AD-STATE-01 … 04 · AD-PERM-02 · design D9): three rows for the admin with their counts and no badge on an
// ACTIVE role, `?archived=1` adds Cashier with the muted badge, the read-only viewers see the same list, the forbidden
// page for Ko Aung with no request made, the empty message, the skeleton and the error state with Retry.
const push = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ current: '' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles',
  useSearchParams: () => new URLSearchParams(search.current),
}));
const { RolesScreen } = await import('./roles-screen');

const LIST = 'GET /api/v1/roles';
const ARCHIVED_LIST = 'GET /api/v1/roles?include_archived=true';
const three = json(200, { items: [ROLES.admin, ROLES.manager, ROLES.barber] });

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  push.mockReset();
  search.current = '';
  mockViewport(1280);
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const rowOf = (name: string) =>
  within(screen.getByTestId(`role-row-${name}`).closest('tr') as HTMLElement);

describe('The role list — the table', () => {
  it('Scenario: Admin — three rows with the counts, and no badge on an ACTIVE role', async () => {
    routeFetch(fetchMock, { [LIST]: three });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByTestId('role-row-Admin');
    expect(screen.getAllByRole('columnheader').map((cell) => cell.textContent)).toStrictEqual([
      'Name',
      'Codes',
      'People',
      'Status',
    ]);
    expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(4);
    expect(
      ['Admin', 'Manager', 'Barber'].map((name) =>
        rowOf(name)
          .getAllByRole('cell')
          .map((cell) => cell.textContent),
      ),
    ).toStrictEqual([
      ['AdminCompany admin', String(PERMISSIONS.length), '1', ''],
      ['Manager', '6', '2', ''],
      ['Barber', '0', '5', ''],
    ]);
    // the badge is on the role that holds all five role codes and on no other
    expect(
      screen.getAllByTestId(/^role-admin-badge-/).map((badge) => badge.textContent),
    ).toStrictEqual(['Company admin']);
    expect(screen.getByTestId('role-admin-badge-Admin')).toBeTruthy();
    expect(document.querySelector('[data-slot="status-badge"]')).toBeNull();
  });

  it('Scenario: Show archived adds Cashier with the muted Archived badge and keeps ?archived=1 in the address', async () => {
    routeFetch(fetchMock, {
      [LIST]: three,
      [ARCHIVED_LIST]: json(200, {
        items: [ROLES.admin, ROLES.manager, ROLES.barber, ROLES.cashier],
      }),
    });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByTestId('role-row-Admin');
    fireEvent.click(screen.getByTestId('role-show-archived'));
    await screen.findByTestId('role-row-Cashier');
    const badge = rowOf('Cashier').getByText('Archived').closest('[data-slot="status-badge"]');
    expect(badge?.getAttribute('data-tone')).toBe('muted');
    expect(window.location.search).toBe('?archived=1');
  });

  it('Scenario: the address ?archived=1 starts with the archived roles shown', async () => {
    search.current = 'archived=1';
    routeFetch(fetchMock, {
      [ARCHIVED_LIST]: json(200, { items: [ROLES.admin, ROLES.cashier] }),
    });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByTestId('role-row-Cashier');
    expect(screen.getByTestId('role-show-archived').getAttribute('aria-checked')).toBe('true');
  });

  it('a row opens the role page', async () => {
    routeFetch(fetchMock, { [LIST]: three });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    fireEvent.click(await screen.findByTestId('role-row-Manager'));
    expect(push).toHaveBeenCalledWith(`/roles/${ROLES.manager.id}`);
  });
});

describe('The role list — who sees it', () => {
  it('Scenario: Ma Hnin (role.assign) and Ko Min (role.view) see the same list', async () => {
    for (const me of [ROLE_PEOPLE.hnin, ROLE_PEOPLE.min]) {
      routeFetch(fetchMock, { [LIST]: three });
      const { unmount } = renderPos(<RolesScreen />, { me });
      await screen.findByTestId('role-row-Manager');
      unmount();
    }
  });

  it('Scenario: Ko Aung has no role code — the forbidden page and no request', () => {
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.aung });
    expect(screen.getByTestId('refused-page')).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: an answer of 403 shows the forbidden page', async () => {
    routeFetch(fetchMock, { [LIST]: json(403, problem(403, 'forbidden')) });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.min });
    await screen.findByTestId('refused-page');
  });
});

describe('The role list — the states (AD-STATE-01 … 04)', () => {
  it('Scenario: an empty list shows the empty message', async () => {
    routeFetch(fetchMock, { [LIST]: json(200, { items: [] }) });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByText('No roles yet.');
  });

  it('Scenario: the skeleton shows while the list loads', () => {
    fetchMock.mockImplementation(() => new Promise(() => undefined));
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    expect(screen.getByTestId('role-skeleton')).toBeTruthy();
  });

  it('Scenario: a failed first load shows the error state with the error id and Retry, and Retry loads again', async () => {
    let attempt = 0;
    routeFetch(fetchMock, {
      [LIST]: () => {
        attempt += 1;
        return attempt === 1
          ? json(500, problem(500, 'internal_error', { request_id: 'req-77' }))
          : three.clone();
      },
    });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByText(/req-77/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByTestId('role-row-Admin');
  });
});

// add-role-permission-matrix task 7.5 — *New role* (company-scope `role.create`): the button for U Kyaw Zin only, the
// dialog opens from it, and the created role's editor opens.
describe('The role list — New role', () => {
  it('Scenario: U Kyaw Zin sees New role; Ma Hnin and Ko Htet (branch scope) do not', async () => {
    routeFetch(fetchMock, { [LIST]: three });
    const view = renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByTestId('role-row-Admin');
    expect(screen.getByTestId('role-new')).toBeTruthy();
    view.unmount();
    for (const me of [ROLE_PEOPLE.hnin, ROLE_PEOPLE.htet]) {
      const next = renderPos(<RolesScreen />, { me });
      await screen.findByTestId('role-row-Admin');
      expect(screen.queryByTestId('role-new')).toBeNull();
      next.unmount();
    }
  });

  it('Scenario: Create opens the new role editor', async () => {
    routeFetch(fetchMock, {
      [LIST]: three,
      'POST /api/v1/roles': json(201, ROLES.cashier),
    });
    renderPos(<RolesScreen />, { me: ROLE_PEOPLE.kyawZin });
    await screen.findByTestId('role-row-Admin');
    fireEvent.click(screen.getByTestId('role-new'));
    fireEvent.change(screen.getByTestId('role-name_mm'), { target: { value: 'ငွေကိုင်' } });
    fireEvent.click(screen.getByTestId('role-new-create'));
    await vi.waitFor(() => expect(push).toHaveBeenCalledWith(`/roles/${ROLES.cashier.id}`));
  });
});
