// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { PEOPLE } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { ROLE_PEOPLE } from '../../test/fixtures/roles';

// add-role-permission-matrix task 7.1 — "The Team › Roles menu item is shown to holders of any role code" (AD-NAV-02 ·
// AD-PERM-02 · design D9): the rail module Team and the More screen carry Roles for a holder of any `role.*` code, a
// Barber finds none, and a user with an employee code sees one module Team with both items.
const pathname = vi.hoisted(() => ({ current: '/today' }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => pathname.current,
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  pathname.current = '/today';
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const rail = useStaffRail();
  const team = rail.nav.find((module) => module.key === 'team');
  return (
    <output data-testid="rail">
      {JSON.stringify({
        team: team === undefined ? null : [team.label, team.items?.map((i) => [i.label, i.href])],
        active: [rail.activeKey, rail.activeItemKey],
      })}
    </output>
  );
}
const railOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const rail = JSON.parse(screen.getByTestId('rail').textContent) as {
    team: unknown;
    active: unknown;
  };
  unmount();
  return rail;
};

describe('add-role-permission-matrix · Team › Roles is shown only to holders of a role code', () => {
  it('Scenario: U Kyaw Zin, Ma Hnin (role.assign) and Ko Min (role.view) — the rail module Team with Roles, and More', () => {
    for (const me of [ROLE_PEOPLE.kyawZin, ROLE_PEOPLE.hnin, ROLE_PEOPLE.min]) {
      expect(railOf(me).team).toStrictEqual(['Team', [['Roles', '/roles']]]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      const link = screen.getByTestId('more-team-roles');
      expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
        'Team › Roles',
        '/roles',
      ]);
      unmount();
    }
  });

  it('Scenario: Ko Aung has no Roles item — rail and More', () => {
    expect(railOf(ROLE_PEOPLE.aung).team).toBeNull();
    renderPos(<MoreScreen />, { me: ROLE_PEOPLE.aung });
    expect(screen.queryByTestId('more-team-roles')).toBeNull();
    expect(screen.queryByTestId('more-team-nav')).toBeNull();
  });

  it('Scenario: the module is shared — Employees and Roles in one module Team', () => {
    const both: MeResponse = {
      ...ROLE_PEOPLE.kyawZin,
      grants: [...ROLE_PEOPLE.kyawZin.grants, ...PEOPLE.kyawZin.grants],
    };
    expect(railOf(both).team).toStrictEqual([
      'Team',
      [
        ['Employees', '/employees'],
        ['Roles', '/roles'],
      ],
    ]);
  });

  it('keeps Team highlighted, with Roles active, on /roles and on a role page', () => {
    for (const path of ['/roles', '/roles/0199a3f2-0000-7000-800c-000000000002']) {
      pathname.current = path;
      expect(railOf(ROLE_PEOPLE.kyawZin).active).toStrictEqual(['team', 'roles']);
    }
  });
});
