// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { ELIGIBILITY_PEOPLE } from '../../test/eligibility-fixtures';
import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';

// add-service-eligibility task 4.1 — spec "Settings › Eligibility shows one branch's matrix from a date"
// (AD-NAV-02 · AD-PERM-03 · design D6): the rail's Settings module and the More screen's Settings list carry
// Eligibility for a holder of an eligibility code (U Kyaw Zin, Ma Hnin), not for Ko Aung.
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
  const settings = useStaffRail().nav.find((module) => module.key === 'settings');
  return (
    <output data-testid="rail">
      {JSON.stringify(settings?.items?.map((item) => [item.key, item.label, item.href]) ?? [])}
    </output>
  );
}
const settingsOf = (me: MeResponse) => {
  const { unmount } = renderPos(<RailProbe />, { me });
  const items = JSON.parse(screen.getByTestId('rail').textContent) as string[][];
  unmount();
  return items;
};

describe('add-service-eligibility · services-pricing · Settings › Eligibility is listed only for eligibility holders', () => {
  it('Scenario: The admin and the manager see the entry — rail and More', () => {
    for (const me of [
      ELIGIBILITY_PEOPLE.kyawZin,
      ELIGIBILITY_PEOPLE.hnin,
      ELIGIBILITY_PEOPLE.viewer,
    ]) {
      expect(settingsOf(me)).toContainEqual([
        'eligibility',
        'Eligibility',
        '/settings/eligibility',
      ]);
    }
    renderPos(<MoreScreen />, { me: ELIGIBILITY_PEOPLE.hnin });
    expect(screen.getByTestId('more-settings-eligibility').textContent).toBe('Eligibility');
  });

  it('Scenario: A barber has no entry', () => {
    expect(settingsOf(ELIGIBILITY_PEOPLE.aung).map(([key]) => key)).not.toContain('eligibility');
    renderPos(<MoreScreen />, { me: ELIGIBILITY_PEOPLE.aung });
    expect(screen.queryByTestId('more-settings-eligibility')).toBeNull();
  });
});
