// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { SCHEDULE_PEOPLE } from '../../test/schedule-fixtures';

// add-schedule-patterns task 6.1 — "The weekly pattern editor": the Team module of the rail and the More screen
// carry Schedule for a holder of a `schedule.*` code, *My schedule* is there for every employee, and Ko Aung,
// a Barber with no code, finds no Team entry (AD-NAV-02 · AD-PERM-02 · AD-PERM-03 · design D9).
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/today',
  useSearchParams: () => new URLSearchParams(),
}));
const { useStaffRail } = await import('../pos/StaffBottomNav');
const { MoreScreen } = await import('../../app/staff/(authed)/more/more-screen');

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  routeFetch(fetchMock, { 'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }) });
});
afterEach(() => vi.unstubAllGlobals());

function RailProbe() {
  const team = useStaffRail().nav.find((module) => module.key === 'team');
  return (
    <output data-testid="rail">
      {JSON.stringify(
        team === undefined ? null : [team.label, team.items?.map((i) => [i.label, i.href])],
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

describe('add-schedule-patterns · scheduling · Team › Schedule is shown only to holders of a schedule code', () => {
  it('Scenario: Ma Hnin and U Kyaw Zin — the rail module Team with Schedule, and More', () => {
    for (const me of [SCHEDULE_PEOPLE.hnin, SCHEDULE_PEOPLE.kyawZin, SCHEDULE_PEOPLE.viewer]) {
      expect(teamOf(me)).toStrictEqual(['Team', [['Schedule', '/team/schedule/pattern']]]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      expect(screen.getByTestId('more-team-schedule').textContent).toBe('Team › Schedule');
      unmount();
    }
  });

  it('Scenario: Ko Aung has no Team entry but finds My schedule — rail and More', () => {
    expect(teamOf(SCHEDULE_PEOPLE.aung)).toBeNull();
    renderPos(<MoreScreen />, { me: SCHEDULE_PEOPLE.aung });
    expect(screen.queryByTestId('more-team-schedule')).toBeNull();
    const link = screen.getByTestId('more-my-schedule');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
      'My schedule',
      '/me/schedule',
    ]);
  });
});
