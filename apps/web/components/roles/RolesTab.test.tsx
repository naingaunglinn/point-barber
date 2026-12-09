// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS, employeeOf } from '../../test/employee-fixtures';
import {
  ASSIGN_PEOPLE,
  PICKED,
  PICKER_ROLES,
  assignmentOf,
} from '../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { RolesTab } from './RolesTab';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 9.1 — "The employee page has a Roles tab with one row per assignment" (AD-EMP-02 ·
// D-ROLE-05 / 06 · AD-PERM-02 · P1.EMP.10): Ko Aung's tab for the admin, what Ma Hnin may change (a B3 row yes, a
// company row no), the muted History, *Assign role* only for `role.assign`, and a revoke that moves the row to History.
const AUNG = employeeOf({ id: EMPLOYEE_IDS.E004 });
const ZIN = employeeOf({
  id: EMPLOYEE_IDS.E001,
  employee_code: 'E001',
  name_mm: 'ဦးကျော်ဇင်',
  name_en: 'U Kyaw Zin',
});
const BARBER = assignmentOf(PICKED.barber, { scope: [SUMMARIES.B3] });
const MANAGER_REVOKED = assignmentOf(PICKED.manager, {
  scope: [SUMMARIES.B1, SUMMARIES.B3],
  assigned_at: '2026-09-15T09:00:00.000+06:30',
  revoked_at: '2026-10-05T09:30:00.000+06:30',
});
const ADMIN = assignmentOf(PICKED.admin, { scope: 'company' });
const listOf = (id: string) => `GET /api/v1/employees/${id}/roles`;

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (employee: typeof AUNG, person: keyof typeof ASSIGN_PEOPLE) =>
  renderPos(<RolesTab employee={employee} />, { me: ASSIGN_PEOPLE[person] });

describe('add-role-permission-matrix · the Roles tab', () => {
  it("Scenario: Ko Aung's tab for the admin — one row Barber · B3, assigned 01/Sep/2026, Revoke and Assign role; no History", async () => {
    routeFetch(fetchMock, { [listOf(AUNG.id)]: json(200, { items: [BARBER] }) });
    open(AUNG, 'kyawZin');
    const row = await screen.findByTestId(`role-assignment-${BARBER.id}`);
    expect(row.textContent).toContain('Barber · B3');
    expect(row.textContent).toContain('Assigned · 01/Sep/2026');
    expect(within(row).getByTestId(`role-revoke-${BARBER.id}`)).toBeTruthy();
    expect(screen.getByTestId('role-assign')).toBeTruthy();
    expect(screen.queryByTestId('role-history')).toBeNull();
  });

  it('Scenario: a manager sees what she may change — Revoke on a B3 row, none on a company-scope Admin row', async () => {
    routeFetch(fetchMock, {
      [listOf(AUNG.id)]: json(200, { items: [BARBER] }),
      [listOf(ZIN.id)]: json(200, { items: [ADMIN] }),
    });
    const { unmount } = open(AUNG, 'hnin');
    await screen.findByTestId(`role-assignment-${BARBER.id}`);
    expect(screen.getByTestId(`role-revoke-${BARBER.id}`)).toBeTruthy();
    unmount();
    open(ZIN, 'hnin');
    const row = await screen.findByTestId(`role-assignment-${ADMIN.id}`);
    expect(row.textContent).toContain('Admin · Company');
    expect(screen.queryByTestId(`role-revoke-${ADMIN.id}`)).toBeNull();
  });

  it('Scenario: a row that also names a branch she does not cover has no Revoke', async () => {
    const wide = assignmentOf(PICKED.manager, { scope: [SUMMARIES.B1, SUMMARIES.B3] });
    routeFetch(fetchMock, { [listOf(AUNG.id)]: json(200, { items: [wide] }) });
    open(AUNG, 'hnin');
    await screen.findByTestId(`role-assignment-${wide.id}`);
    expect(screen.queryByTestId(`role-revoke-${wide.id}`)).toBeNull();
  });

  it('Scenario: History — the revoked Manager at B1, B3 is muted with its revoked date', async () => {
    routeFetch(fetchMock, {
      [listOf(AUNG.id)]: json(200, { items: [BARBER, MANAGER_REVOKED] }),
    });
    open(AUNG, 'kyawZin');
    await screen.findByTestId(`role-assignment-${BARBER.id}`);
    const history = screen.getByTestId('role-history');
    const row = within(history).getByTestId(`role-assignment-${MANAGER_REVOKED.id}`);
    expect(row.textContent).toContain('Manager · B1, B3');
    expect(row.textContent).toContain('Revoked · 05/Oct/2026');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(row.className).toContain('text-muted-foreground');
  });

  it('Scenario: Assign role only for a role.assign holder', async () => {
    routeFetch(fetchMock, { [listOf(AUNG.id)]: json(200, { items: [BARBER] }) });
    open(AUNG, 'aung');
    await screen.findByTestId(`role-assignment-${BARBER.id}`);
    expect(screen.queryByTestId('role-assign')).toBeNull();
    expect(screen.queryByTestId(`role-revoke-${BARBER.id}`)).toBeNull();
  });

  it('shows the empty message for a person with no role', async () => {
    routeFetch(fetchMock, { [listOf(AUNG.id)]: json(200, { items: [] }) });
    open(AUNG, 'kyawZin');
    expect(await screen.findByText('This person holds no role.')).toBeTruthy();
  });

  it('Scenario: A normal revoke — Revoke asks first, one POST, and the row moves to History', async () => {
    let revoked = false;
    routeFetch(fetchMock, {
      [listOf(AUNG.id)]: () =>
        json(200, {
          items: revoked ? [{ ...BARBER, revoked_at: '2026-10-05T10:00:00.000+06:30' }] : [BARBER],
        }),
      [`POST /api/v1/employees/${AUNG.id}/roles/${BARBER.id}/revoke`]: () => {
        revoked = true;
        return json(200, { ...BARBER, revoked_at: '2026-10-05T10:00:00.000+06:30' });
      },
    });
    open(AUNG, 'kyawZin');
    fireEvent.click(await screen.findByTestId(`role-revoke-${BARBER.id}`));
    expect(
      screen.getByText('Ko Aung will lose the role Barber (B3) now. Their other roles stay.'),
    ).toBeTruthy();
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() =>
      expect(
        within(screen.getByTestId('role-history')).getByTestId(`role-assignment-${BARBER.id}`),
      ).toBeTruthy(),
    );
    expect(screen.queryByTestId(`role-revoke-${BARBER.id}`)).toBeNull();
  });

  it('Assign role opens the dialog, and a role already held is not offered again', async () => {
    routeFetch(fetchMock, {
      [listOf(AUNG.id)]: json(200, { items: [BARBER] }),
      'GET /api/v1/roles': json(200, { items: PICKER_ROLES }),
    });
    open(AUNG, 'kyawZin');
    await screen.findByTestId(`role-assignment-${BARBER.id}`);
    fireEvent.click(screen.getByTestId('role-assign'));
    await screen.findByTestId('assign-role-select');
    expect(screen.queryByTestId(`assign-role-${PICKED.barber.id}`)).toBeNull();
    expect(screen.getByTestId(`assign-role-${PICKED.manager.id}`)).toBeTruthy();
  });
});
