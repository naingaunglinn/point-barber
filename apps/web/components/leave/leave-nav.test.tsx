// @vitest-environment jsdom
import { cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { LEAVE_PEOPLE, L } from '../../test/leave-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json, renderStaff } from '../../test/render';
import { SCHEDULE_PEOPLE } from '../../test/schedule-fixtures';

// add-leave-requests task 6.1 — "Team › Leave for holders of a leave code" (AD-NAV-02 · AD-NAV-06 ·
// AD-NAV-07 · AD-PERM-03 · design D10): *My schedule*, *My leave*, *Clock in/out* and *My attendance* are in the user menu (admin-panel.md "user menu | Me"); *My leave* is also in More for Ko Aung, Ma Hnin and
// U Kyaw Zin; the rail module Team carries Leave for a holder of a leave code, and for Ko Aung there is
// no Team entry; `/leave/<id>` opens the drawer on Team or on Me by the grants.
const replace = vi.hoisted(() => vi.fn<(url: string) => void>());
const push = vi.hoisted(() => vi.fn<(url: string) => void>());
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push, replace, refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');
const { SessionLayer } = await import('../../lib/session/session-layer');
const { LeaveRedirect } = await import('../../app/staff/(authed)/leave/[id]/leave-redirect');

/** Page content in the tests (a value, not JSX text — CG-I18N-01 lints JSX text). */
const PAGE = 'page';
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  replace.mockReset();
  push.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const team = useStaffRail().nav.find((module) => module.key === 'team');
  return (
    <output data-testid="rail">
      {JSON.stringify(
        team === undefined
          ? null
          : [team.label, team.href, team.items?.map((i) => [i.label, i.href])],
      )}
    </output>
  );
}
const teamOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const team = JSON.parse(screen.getByTestId('rail').textContent) as unknown;
  unmount();
  return team;
};

describe('add-leave-requests · leave · Team › Leave is shown only to holders of a leave code', () => {
  it('Scenario: Ma Hnin and U Kyaw Zin — the rail module Team with Leave, and More', () => {
    for (const me of [LEAVE_PEOPLE.hnin, LEAVE_PEOPLE.kyawZin]) {
      expect(teamOf(me)).toStrictEqual(['Team', '/team/leave', [['Leave', '/team/leave']]]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      const link = screen.getByTestId('nav-team-leave');
      expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
        'Team › Leave',
        '/team/leave',
      ]);
      unmount();
    }
  });

  it('Scenario: Ko Aung has no Team entry — rail and More — but finds My leave', () => {
    expect(teamOf(LEAVE_PEOPLE.aung)).toBeNull();
    renderPos(<MoreScreen />, { me: LEAVE_PEOPLE.aung });
    expect(screen.queryByTestId('nav-team-leave')).toBeNull();
    const link = screen.getByTestId('nav-me-leave');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual(['My leave', '/me/leave']);
  });

  it('a user with both kinds of code sees Schedule and Leave, Schedule first', () => {
    const both = {
      ...SCHEDULE_PEOPLE.hnin,
      grants: [...SCHEDULE_PEOPLE.hnin.grants, ...LEAVE_PEOPLE.hnin.grants],
    };
    expect(teamOf(both)).toStrictEqual([
      'Team',
      '/team/schedule',
      [
        ['Schedule', '/team/schedule'],
        ['Leave', '/team/leave'],
      ],
    ]);
  });

  it.each(['aung', 'hnin', 'kyawZin'] as const)(
    'Scenario: the user menu of %s carries My schedule, My leave, Clock in/out and My attendance',
    async (who) => {
      fetchMock.mockImplementation((url) =>
        Promise.resolve(
          url === '/api/v1/me' ? json(200, LEAVE_PEOPLE[who]) : json(200, { items: [] }),
        ),
      );
      renderStaff(
        <SessionLayer locale="en">
          <p data-testid="page">{PAGE}</p>
        </SessionLayer>,
      );
      fireEvent.pointerDown(await screen.findByTestId('user-menu-toggle'), {
        button: 0,
        pointerType: 'mouse',
      });
      expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toStrictEqual([
        'My schedule',
        'My leave',
        'Clock in/out',
        'My attendance',
        'Install app',
        'My devices',
        'Sign out',
      ]);
      fireEvent.click(screen.getByTestId('user-menu-my-leave'));
      expect(push).toHaveBeenCalledWith('/me/leave');
      cleanup();
    },
  );

  it('Scenario: /leave/<id> opens the drawer on Team › Leave for a leave holder, on My leave for Ko Aung', () => {
    const first = renderPos(<LeaveRedirect id={L.aung} />, { me: LEAVE_PEOPLE.hnin });
    expect(replace).toHaveBeenCalledWith(`/team/leave?drawer=leave:${L.aung}`);
    first.unmount();
    replace.mockReset();
    renderPos(<LeaveRedirect id={L.aung} />, { me: LEAVE_PEOPLE.aung });
    expect(replace).toHaveBeenCalledWith(`/me/leave?drawer=leave:${L.aung}`);
  });
});
