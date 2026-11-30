// @vitest-environment jsdom
import { screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MeResponse } from '@point/shared';

import { renderPos, routeFetch } from '../../test/pos-render';
import { json } from '../../test/render';
import { SERVICE_PEOPLE } from '../../test/service-fixtures';

// add-service-catalogue task 7.1 — services-pricing spec "The Services & categories menu and its reach"
// (AD-NAV-02 · AD-PERM-03 · ADR-012 · design D11): the rail's Settings module and the More screen's
// Settings list carry Services & categories for U Kyaw Zin and Ma Hnin (any service.* code), not Ko Aung.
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

describe('add-service-catalogue · services-pricing · The Services & categories menu and its reach', () => {
  it('Scenario: The Admin and the B3 Manager see the entry — rail and More', () => {
    for (const me of [SERVICE_PEOPLE.kyawZin, SERVICE_PEOPLE.hnin]) {
      expect(settingsOf(me)).toContainEqual([
        'services',
        'Services & categories',
        '/settings/services',
      ]);
      const { unmount } = renderPos(<MoreScreen />, { me });
      expect(screen.getByTestId('more-settings-services').textContent).toBe(
        'Services & categories',
      );
      unmount();
    }
  });

  it('Scenario: A barber has no entry', () => {
    renderPos(<MoreScreen />, { me: SERVICE_PEOPLE.aung });
    expect(screen.queryByTestId('more-settings-services')).toBeNull();
    expect(settingsOf(SERVICE_PEOPLE.aung).map(([key]) => key)).not.toContain('services');
  });
});
