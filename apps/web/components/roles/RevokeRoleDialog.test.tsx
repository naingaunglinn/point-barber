// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SUMMARIES } from '../../test/branch-fixtures';
import { EMPLOYEE_IDS } from '../../test/employee-fixtures';
import { ASSIGN_PEOPLE, PICKED, assignmentOf } from '../../test/fixtures/role-assignments';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { mockViewport } from '../../test/viewport';
import { RevokeRoleDialog } from './RevokeRoleDialog';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/employees/x',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix task 9.8 — "Revoking is asked first and the last-admin refusal shows in the dialog"
// (AD-CONF-01 · AD-CONF-02 · AD-RSN-01 · P1.EMP.11b): the consequence names the person, the role and the scope; the
// reason is optional and at most 500; one POST …/revoke; a 409 last_admin shows `roles.error.lastAdminRevoke` inside
// the dialog; at 360 px the buttons are reachable.
const KO_AUNG = EMPLOYEE_IDS.E004;
const MANAGER = assignmentOf(PICKED.manager, { scope: [SUMMARIES.B1, SUMMARIES.B3] });
const ADMIN = assignmentOf(PICKED.admin, { scope: 'company' });
const CODES = new Map([
  [SUMMARIES.B1.id, 'B1'],
  [SUMMARIES.B3.id, 'B3'],
]);
const fetchMock = vi.fn<typeof fetch>();
const onClose = vi.fn();

beforeEach(() => {
  mockViewport(360);
  onClose.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const revokeOf = (assignment: typeof MANAGER) =>
  `POST /api/v1/employees/${KO_AUNG}/roles/${assignment.id}/revoke`;
const open = (assignment: typeof MANAGER) =>
  renderPos(
    <RevokeRoleDialog
      employeeId={KO_AUNG}
      personName="Ko Aung"
      assignment={assignment}
      branchCodes={CODES}
      onClose={onClose}
    />,
    { me: ASSIGN_PEOPLE.kyawZin },
  );
const posts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST');

describe('add-role-permission-matrix · Revoke role dialog', () => {
  it('asks first: the consequence names the person, the role and the scope, and no request is made', () => {
    open(MANAGER);
    expect(
      screen.getByText('Ko Aung will lose the role Manager (B1, B3) now. Their other roles stay.'),
    ).toBeTruthy();
    expect(posts()).toHaveLength(0);
  });

  it('names a company-scope assignment as Company', () => {
    open(ADMIN);
    expect(
      screen.getByText('Ko Aung will lose the role Admin (Company) now. Their other roles stay.'),
    ).toBeTruthy();
  });

  it('Scenario: A normal revoke — one POST with the reason, the toast and the dialog closes', async () => {
    routeFetch(fetchMock, {
      [revokeOf(MANAGER)]: json(200, { ...MANAGER, revoked_at: '2026-10-05T09:30:00.000+06:30' }),
    });
    open(MANAGER);
    fireEvent.change(screen.getByLabelText('Reason (optional)'), {
      target: { value: 'Back to barber only' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(posts()).toHaveLength(1);
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toStrictEqual({
      reason: 'Back to barber only',
    });
  });

  it('Scenario: no reason — the body is empty, and the reason is optional', async () => {
    routeFetch(fetchMock, { [revokeOf(MANAGER)]: json(200, MANAGER) });
    open(MANAGER);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String(posts()[0]?.[1]?.body))).toStrictEqual({});
  });

  it('Scenario: the reason takes at most 500 characters', () => {
    open(MANAGER);
    expect(screen.getByLabelText('Reason (optional)').getAttribute('maxlength')).toBe('500');
  });

  it('Scenario: The last admin — the dialog shows roles.error.lastAdminRevoke and stays open', async () => {
    routeFetch(fetchMock, { [revokeOf(ADMIN)]: json(409, problem(409, 'last_admin')) });
    open(ADMIN);
    fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
    expect((await screen.findByTestId('revoke-last-admin')).textContent).toBe(
      "You can't take this role away: it is the last company admin.",
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Scenario: A phone — Revoke and Go back are both buttons of the dialog', () => {
    open(MANAGER);
    expect(screen.getByRole('button', { name: 'Revoke' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Go back' })).toBeTruthy();
  });
});
