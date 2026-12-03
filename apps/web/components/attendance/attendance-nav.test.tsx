// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { QR_PEOPLE } from '../../test/attendance-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { SCHEDULE_PEOPLE } from '../../test/schedule-fixtures';

// add-attendance-clock task 5.1 (AD-NAV-02 · AD-PERM-02 · AD-STATE-04 · design D10): *Clock in/out* and *My
// attendance* are there for every employee (More and the user menu), *Team › Attendance › Branch QR* for a
// holder of an `attendance_qr.*` code — in the rail's Team module and in More — and for no one else.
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

describe('add-attendance-clock · navigation', () => {
  it('Scenario: A holder of the QR codes only — Team opens on Branch QR', () => {
    expect(railOf(QR_PEOPLE.hnin).team).toStrictEqual([
      '/team/attendance/qr',
      [['attendanceQr', 'Branch QR', '/team/attendance/qr']],
    ]);
  });

  it('Scenario: A holder of both — Schedule first, then Branch QR', () => {
    const both = {
      ...QR_PEOPLE.kyawZin,
      grants: [...QR_PEOPLE.kyawZin.grants, ...SCHEDULE_PEOPLE.kyawZin.grants],
    };
    expect(railOf(both).team).toStrictEqual([
      '/team/schedule',
      [
        ['schedule', 'Schedule', '/team/schedule'],
        ['attendanceQr', 'Branch QR', '/team/attendance/qr'],
      ],
    ]);
  });

  it('Scenario: Ko Aung has no Team entry', () => {
    expect(railOf(QR_PEOPLE.aung).team).toBeNull();
  });

  it('Scenario: On the Branch QR screen the rail marks Branch QR, not Schedule', () => {
    pathname.current = '/team/attendance/qr';
    expect(railOf(QR_PEOPLE.hnin).activeItemKey).toBe('attendanceQr');
    pathname.current = '/team/schedule';
    expect(railOf(SCHEDULE_PEOPLE.hnin).activeItemKey).toBe('schedule');
  });

  it('Scenario: More — every employee finds Clock in/out and My attendance; Branch QR only with a code', () => {
    const { unmount } = renderPos(<MoreScreen />, { me: QR_PEOPLE.aung });
    expect(screen.getByTestId('more-clock').getAttribute('href')).toBe('/me/clock');
    expect(screen.getByTestId('more-clock').textContent).toBe('Clock in/out');
    expect(screen.getByTestId('more-my-attendance').getAttribute('href')).toBe('/me/attendance');
    expect(screen.getByTestId('more-my-attendance').textContent).toBe('My attendance');
    expect(screen.queryByTestId('more-team-attendance-qr')).toBeNull();
    unmount();
    renderPos(<MoreScreen />, { me: QR_PEOPLE.hnin });
    const link = screen.getByTestId('more-team-attendance-qr');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual([
      'Team › Attendance › Branch QR',
      '/team/attendance/qr',
    ]);
    expect(screen.queryByTestId('more-team-schedule')).toBeNull();
  });
});
