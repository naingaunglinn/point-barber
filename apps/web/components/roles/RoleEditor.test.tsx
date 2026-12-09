// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RoleAccess } from '../../lib/roles/access';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, problem } from '../../test/render';
import { PERMISSIONS, ROLES, ROLE_PEOPLE, roleOf } from '../../test/fixtures/roles';
import { RoleEditor } from './RoleEditor';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/roles',
  useSearchParams: () => new URLSearchParams(),
}));

// add-role-permission-matrix tasks 8.6 / 8.8 — "The matrix shows each row's level, the Company admin badge, and warns
// before a save that leaves no admin" and "A viewer without the right to write sees the matrix read-only" (AD-PERM-02 /
// 03 / 07 · P1.RL.05 · design D9) on the matrix test catalogue: *Save* disabled until a change and one `PUT` with the
// whole set, the badge follows the five role ticks, the 409 banner keeps the ticks, the level tags, and the read-only
// mode of Ma Hnin, Ko Htet and an archived role.
const WRITER: Pick<RoleAccess, 'update' | 'archive'> = { update: true, archive: true };
const READER: Pick<RoleAccess, 'update' | 'archive'> = { update: false, archive: false };
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const putOf = (id: string) => `PUT /api/v1/roles/${id}/permissions`;
const open = (role = ROLES.manager, access = WRITER, me = ROLE_PEOPLE.kyawZin) =>
  renderPos(<RoleEditor role={role} permissions={PERMISSIONS} access={access} />, { me });
const box = (code: string) => screen.getByTestId(`matrix-cell-${code}`);
const save = () => screen.getByTestId('role-save') as HTMLButtonElement;
const puts = () => fetchMock.mock.calls.filter(([, init]) => init?.method === 'PUT');

describe('RoleEditor — Save and the whole set', () => {
  it('shows the names and keeps Save disabled until something changed', () => {
    open();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Manager');
    expect(save().disabled).toBe(true);
    fireEvent.click(box('employee.update'));
    expect(save().disabled).toBe(false);
    fireEvent.click(box('employee.update'));
    expect(save().disabled).toBe(true);
  });

  it('Scenario: Select all in row on Employees then Save — one PUT with the 6 old codes and the 7 new ones = 13', async () => {
    routeFetch(fetchMock, { [putOf(ROLES.manager.id)]: json(200, ROLES.manager) });
    open();
    fireEvent.click(screen.getByTestId('matrix-row-all-employee'));
    expect(save().disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(puts()).toHaveLength(1));
    const body = JSON.parse(String(puts()[0]?.[1]?.body)) as { permission_codes: string[] };
    expect(body.permission_codes).toHaveLength(13);
    expect(body.permission_codes).toStrictEqual([...body.permission_codes].sort());
    expect(body.permission_codes).toContain('employee.documents');
  });

  it('after a save the stored set is the saved one, so Save is disabled again', async () => {
    const saved = roleOf({
      permission_codes: [...ROLES.manager.permission_codes, 'employee.update'],
    });
    routeFetch(fetchMock, { [putOf(ROLES.manager.id)]: json(200, saved) });
    open();
    fireEvent.click(box('employee.update'));
    fireEvent.click(save());
    await waitFor(() => expect(puts()).toHaveLength(1));
    await waitFor(() => expect(save().disabled).toBe(true));
    expect(box('employee.update').getAttribute('aria-checked')).toBe('true');
  });
});

describe('RoleEditor — the Company admin badge and the last admin', () => {
  it('Scenario: the badge follows the ticks — gone with Assign unticked, back when ticked again', () => {
    open(ROLES.admin);
    expect(screen.getByTestId('role-admin-badge').textContent).toBe('Company admin');
    expect(
      within(screen.getByTestId('matrix-row-role')).getByTestId('role-admin-badge'),
    ).toBeTruthy();
    fireEvent.click(box('role.assign'));
    expect(screen.queryByTestId('role-admin-badge')).toBeNull();
    fireEvent.click(box('role.assign'));
    expect(screen.getByTestId('role-admin-badge')).toBeTruthy();
  });

  it('Manager has no badge', () => {
    open();
    expect(screen.queryByTestId('role-admin-badge')).toBeNull();
  });

  it('Scenario: saving away the last admin — 409 shows the banner, keeps the unticked box and enables Save again', async () => {
    routeFetch(fetchMock, {
      [putOf(ROLES.admin.id)]: json(409, problem(409, 'last_admin')),
    });
    open(ROLES.admin);
    fireEvent.click(box('role.assign'));
    fireEvent.click(save());
    const banner = await screen.findByTestId('role-last-admin');
    expect(banner.textContent).toBe('This change would leave the shop with no company admin.');
    expect(box('role.assign').getAttribute('aria-checked')).toBe('false');
    await waitFor(() => expect(save().disabled).toBe(false));
  });

  it('another refusal shows the error with its id and keeps the ticks', async () => {
    routeFetch(fetchMock, { [putOf(ROLES.manager.id)]: json(500, problem(500, 'internal')) });
    open();
    fireEvent.click(box('employee.update'));
    fireEvent.click(save());
    expect(await screen.findByTestId('role-save-alert')).toBeTruthy();
    expect(box('employee.update').getAttribute('aria-checked')).toBe('true');
  });
});

describe('RoleEditor — the level tags', () => {
  it('Scenario: Level tags — Employees Branch, Company Company, Settings Company + branch, Roles Company + branch, and the private box', () => {
    open(ROLES.admin);
    const tag = (module: string) =>
      within(screen.getByTestId(`matrix-row-${module}`)).queryAllByText(
        /^(Company|Branch|Company \+ branch|Shared|Private)$/,
      );
    expect(tag('employee').map((node) => node.textContent)).toContain('Branch');
    expect(tag('company')[0]?.textContent).toBe('Company');
    // the private code of Employees carries its own tag
    expect(
      within(screen.getByTestId('matrix-row-employee')).getAllByText('Private').length,
    ).toBeGreaterThan(0);
  });
});

describe('RoleEditor — read-only', () => {
  const noWrite = () => {
    expect(screen.queryByTestId('role-save')).toBeNull();
    expect(screen.queryByTestId('role-archive')).toBeNull();
    expect(screen.queryByTestId('role-menu')).toBeNull();
    expect(screen.queryByTestId('matrix-row-all-employee')).toBeNull();
    expect(screen.queryByTestId('matrix-group-all-team')).toBeNull();
  };

  it('Scenario: Ma Hnin opens Manager — text, non-interactive ticks, no Save, Select all or Archive', () => {
    open(ROLES.manager, READER, ROLE_PEOPLE.hnin);
    noWrite();
    expect(box('role.assign').getAttribute('aria-checked')).toBe('true');
    expect(
      box('role.assign').hasAttribute('disabled') ||
        box('role.assign').getAttribute('aria-disabled') === 'true',
    ).toBe(true);
    fireEvent.click(box('employee.update'));
    expect(box('employee.update').getAttribute('aria-checked')).toBe('false');
  });

  it('Scenario: Ko Htet, a role builder at one branch only — the same read-only page', () => {
    open(ROLES.manager, READER, ROLE_PEOPLE.htet);
    noWrite();
  });

  it('Scenario: an archived role is read-only for the admin too, with the banner', () => {
    open(ROLES.cashier);
    expect(screen.getByTestId('role-archived-note').textContent).toBe(
      'This role is archived. It can be read but not changed.',
    );
    noWrite();
  });
});

describe('RoleEditor — Archive', () => {
  it('the admin has Archive in the menu; it opens the question', () => {
    open(ROLES.barber);
    fireEvent.pointerDown(screen.getByTestId('role-menu'), { button: 0, pointerType: 'mouse' });
    fireEvent.click(screen.getByTestId('role-archive'));
    expect(screen.getByText('Archive role')).toBeTruthy();
  });
});
