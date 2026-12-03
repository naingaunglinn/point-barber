// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { PEOPLE } from '../../test/employee-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { SCHEDULE_PEOPLE } from '../../test/schedule-fixtures';

// add-employee-management task 9.3 — "The Team › Employees menu item is shown to holders of any employee
// code" (AD-NAV-02 · AD-NAV-03 · AD-PERM-02 · design D12): the rail module Team and the More screen carry
// Employees for a holder of any `employee.*` code, a Barber finds none, and a user who also holds a schedule
// code sees one module Team with both items.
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

describe('add-employee-management · Team › Employees is shown only to holders of an employee code', () => {
  it('Scenario: Ma Hnin and U Kyaw Zin — the rail module Team with Employees, and More', () => {
    for (const me of [PEOPLE.hnin, PEOPLE.kyawZin]) {
      expect(railOf(me).team).toStrictEqual(['Team', [['Employees', '/employees']]]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      const link = screen.getByTestId('more-team-employees');
      expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
        'Team › Employees',
        '/employees',
      ]);
      unmount();
    }
  });

  it('Scenario: Ko Aung has no Employees item — rail and More', () => {
    expect(railOf(PEOPLE.aung).team).toBeNull();
    renderPos(<MoreScreen />, { me: PEOPLE.aung });
    expect(screen.queryByTestId('more-team-employees')).toBeNull();
    expect(screen.queryByTestId('more-team-nav')).toBeNull();
  });

  it('a branch code that is not an employee code gives no item', () => {
    expect(railOf(SCHEDULE_PEOPLE.aung).team).toBeNull();
  });

  it('Scenario: The module is shared — Schedule and Employees in one module Team, not two', () => {
    const both: MeResponse = {
      ...SCHEDULE_PEOPLE.hnin,
      grants: [...SCHEDULE_PEOPLE.hnin.grants, ...PEOPLE.hnin.grants],
    };
    const { team } = railOf(both);
    expect(team).toStrictEqual([
      'Team',
      [
        ['Schedule', '/team/schedule'],
        ['Employees', '/employees'],
      ],
    ]);
    const { unmount } = renderPos(<MoreScreen />, { me: both });
    expect(screen.getByTestId('more-team-schedule')).toBeTruthy();
    expect(screen.getByTestId('more-team-employees')).toBeTruthy();
    unmount();
  });

  it('keeps Team highlighted, with Employees active, on /employees and on an employee page', () => {
    for (const path of ['/employees', '/employees/0199a3f2-0000-7000-8003-00000000e004']) {
      pathname.current = path;
      expect(railOf(PEOPLE.kyawZin).active).toStrictEqual(['team', 'employees']);
    }
  });
});
