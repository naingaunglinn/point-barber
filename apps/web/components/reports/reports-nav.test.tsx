// @vitest-environment jsdom
import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { REPORT_PEOPLE, catalogueOf } from '../../test/report-fixtures';

// add-reports-sales task 9.1 (tests first) — spec "Reports appear in the navigation for holders of a report" (AD-NAV-02 ·
// AD-RPT-04 · RS1 ★): the rail shows *Reports* when P8.RPT.01 returns a report with a screen, it is the active module on
// `/reports…`, a Barber has no item, and the More screen carries the link for a phone.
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
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function RailProbe() {
  const rail = useStaffRail();
  const reports = rail.nav.find((module) => module.key === 'reports');
  return (
    <output data-testid="rail">
      {JSON.stringify({
        reports: reports === undefined ? null : [reports.label, reports.href],
        active: rail.activeKey,
      })}
    </output>
  );
}

const railOf = async (me: MeResponse) => {
  renderPos(<RailProbe />, { me });
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
  await new Promise((resolve) => setTimeout(resolve, 30));
  return JSON.parse(screen.getByTestId('rail').textContent) as {
    reports: unknown;
    active: unknown;
  };
};

describe('The Reports menu item', () => {
  beforeEach(() => {
    routeFetch(fetchMock, {
      'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
      'GET /api/v1/reports': json(200, catalogueOf()),
    });
  });

  it('Scenario: Ma Hnin has Reports — the rail module opens /reports', async () => {
    expect((await railOf(REPORT_PEOPLE.hnin)).reports).toStrictEqual(['Reports', '/reports']);
  });

  it('the module is the active one on a report screen', async () => {
    pathname.current = '/reports/barber-performance';
    expect((await railOf(REPORT_PEOPLE.hnin)).active).toBe('reports');
  });

  it('Scenario: Barber has no Reports item — the catalogue is empty', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
      'GET /api/v1/reports': json(200, { items: [] }),
    });
    expect((await railOf(REPORT_PEOPLE.aung)).reports).toBeNull();
  });

  it('the More screen links Reports for a holder', async () => {
    renderPos(<MoreScreen />, { me: REPORT_PEOPLE.hnin });
    const link = await screen.findByTestId('more-reports');
    expect([link.textContent, link.getAttribute('href')]).toStrictEqual(['Reports', '/reports']);
  });

  it('the More screen has no Reports link for a Barber', async () => {
    routeFetch(fetchMock, {
      'GET /api/v1/me/visits?status=1&status=2': json(200, { items: [] }),
      'GET /api/v1/reports': json(200, { items: [] }),
    });
    renderPos(<MoreScreen />, { me: REPORT_PEOPLE.aung });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.queryByTestId('more-reports')).toBeNull();
  });
});
