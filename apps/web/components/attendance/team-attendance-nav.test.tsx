// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { ATTENDANCE_PEOPLE } from '../../test/attendance-records-fixtures';
import { QR_PEOPLE } from '../../test/attendance-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-attendance-records task 6.1 (spec "Team › Attendance has Today, Exceptions and Records" · AD-NAV-02 ·
// AD-PERM-02): *Team › Attendance* is in the rail's Team module and in More for a holder of any `attendance.*`
// code, before *Branch QR*, and for no one else; its screens keep the module highlighted and mark *Attendance*.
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
        team:
          team === undefined ? null : [team.href, team.items?.map((i) => [i.key, i.label, i.href])],
        activeItemKey: rail.activeItemKey ?? null,
      })}
    </output>
  );
}
const railOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const rail = JSON.parse(screen.getByTestId('rail').textContent) as {
    team: [string, [string, string, string][]] | null;
    activeItemKey: string | null;
  };
  unmount();
  return rail;
};

describe('add-attendance-records · navigation', () => {
  it('Scenario: Ma Hnin — Team opens on Attendance', () => {
    expect(railOf(ATTENDANCE_PEOPLE.hnin).team).toStrictEqual([
      '/team/attendance',
      [['attendance', 'Attendance', '/team/attendance']],
    ]);
  });

  it('Scenario: A holder of attendance.view only still sees it, and Branch QR comes after it', () => {
    const both = {
      ...ATTENDANCE_PEOPLE.viewer,
      grants: [...ATTENDANCE_PEOPLE.viewer.grants, ...QR_PEOPLE.hnin.grants],
    };
    expect(railOf(both).team).toStrictEqual([
      '/team/attendance',
      [
        ['attendance', 'Attendance', '/team/attendance'],
        ['attendanceQr', 'Branch QR', '/team/attendance/qr'],
      ],
    ]);
  });

  it('Scenario: Ko Aung, a barber with no attendance code, has no Team entry', () => {
    expect(railOf(ATTENDANCE_PEOPLE.aung).team).toBeNull();
  });

  it('Scenario: The rail marks Attendance on its screens and Branch QR on the poster', () => {
    pathname.current = '/team/attendance';
    expect(railOf(ATTENDANCE_PEOPLE.hnin).activeItemKey).toBe('attendance');
    pathname.current = '/team/attendance/qr';
    expect(railOf(QR_PEOPLE.hnin).activeItemKey).toBe('attendanceQr');
  });

  it('Scenario: More — the link is there with a code and absent without', () => {
    const { unmount } = renderPos(<MoreScreen />, { me: ATTENDANCE_PEOPLE.aung });
    expect(screen.queryByTestId('more-team-attendance')).toBeNull();
    unmount();
    renderPos(<MoreScreen />, { me: ATTENDANCE_PEOPLE.hnin });
    const link = screen.getByTestId('more-team-attendance');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
      'Team › Attendance',
      '/team/attendance',
    ]);
  });
});
