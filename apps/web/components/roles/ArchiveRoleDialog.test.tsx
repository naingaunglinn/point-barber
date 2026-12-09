// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { ROLES, ROLE_PEOPLE, roleOf } from '../../test/fixtures/roles';
import { ArchiveRoleDialog } from './ArchiveRoleDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 7.6 — "A new role and an archive are asked for in dialogs" (AD-CONF-02 · P1.RL.06 ·
// design D9): the question first with `roles.archive.consequence`; Barber (5 holders) shows `roles.archive.inUse` with 5,
// Admin the `roles.error.lastAdminArchive`, both inside the dialog with the role unchanged; Cashier (nobody holds it)
// archives, the toast shows and the dialog closes.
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

const archiveOf = (id: string) => `POST /api/v1/roles/${id}/archive`;
const open = (role: Parameters<typeof ArchiveRoleDialog>[0]['role']) =>
  renderPos(<ArchiveRoleDialog role={role} onClose={onClose} />, { me: ROLE_PEOPLE.kyawZin });
const confirm = () => fireEvent.click(screen.getByText('Archive'));

describe('Archive role dialog', () => {
  it('asks first, with the consequence and no request', () => {
    open(ROLES.barber);
    expect(screen.getByText('Archive role')).toBeTruthy();
    expect(
      screen.getByText('Archiving Barber keeps its history. It can no longer be given to anyone.'),
    ).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Scenario: Barber is in use — the dialog shows "5 people still hold this role" and the role is unchanged', async () => {
    routeFetch(fetchMock, {
      [archiveOf(ROLES.barber.id)]: json(
        409,
        problem(409, 'role_in_use', { context: { active_assignments: 5 } }),
      ),
    });
    open(ROLES.barber);
    confirm();
    const refusal = await screen.findByTestId('role-archive-refusal');
    expect(refusal.textContent).toBe(
      '5 people still hold this role. Take it away from them first.',
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Scenario: the Admin role — roles.error.lastAdminArchive inside the dialog', async () => {
    routeFetch(fetchMock, {
      [archiveOf(ROLES.admin.id)]: json(409, problem(409, 'last_admin')),
    });
    open(ROLES.admin);
    confirm();
    const refusal = await screen.findByTestId('role-archive-refusal');
    expect(refusal.textContent).toBe("You can't archive the role of the last company admin.");
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Scenario: an unused role — one POST, the dialog closes', async () => {
    const unused = roleOf({ id: ROLES.cashier.id, name_mm: 'Cashier', name_en: 'Cashier' });
    routeFetch(fetchMock, { [archiveOf(unused.id)]: json(200, ROLES.cashier) });
    open(unused);
    confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(1);
  });

  it('Scenario: another refusal shows the error with its id and keeps the dialog', async () => {
    routeFetch(fetchMock, {
      [archiveOf(ROLES.barber.id)]: json(500, problem(500, 'internal')),
    });
    open(ROLES.barber);
    confirm();
    expect(await screen.findByTestId('role-archive-alert')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Go back closes without a request', () => {
    open(ROLES.barber);
    fireEvent.click(screen.getByText('Go back'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
